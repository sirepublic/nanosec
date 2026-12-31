package service

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/todo"
)

// Only a successful transition to the end can settle a scoped batch. Match
// wildcard patterns exactly as engine.Advance does, including a missing node.
func deliveryOutcomes(wf *store.Workflow, graph spec.Workflow, key string) []string {
	if wf.DeliveryScope == nil {
		return nil
	}
	var out []string
	for _, result := range []string{store.OutcomeDone, store.OutcomeApproved} {
		for _, edge := range graph.Transitions {
			on := edge.On
			if edge.Activate == spec.End && on.Type == "task.completed" && (on.Node == "" || on.Node == key) && (on.Outcome == "" || on.Outcome == result) {
				out = append(out, result)
				break
			}
		}
	}
	return out
}

func checkDeliveryResults(wf *store.Workflow, graph spec.Workflow, key, outcome string, rows []store.DeliveryResult) error {
	if !slices.Contains(deliveryOutcomes(wf, graph, key), outcome) {
		if len(rows) > 0 {
			return fmt.Errorf("%w: delivery_results only accepted on successful terminal tasks", ErrBadBody)
		}
		return nil
	}
	return validateDeliveryRows(wf.DeliveryScope.Members, rows)
}

func validateDeliveryRows(members []store.TodoBatchMember, rows []store.DeliveryResult) error {
	if len(rows) != len(members) || len(rows) == 0 {
		return fmt.Errorf("%w: delivery_results requires one entry for each of %d todos", ErrBadBody, len(members))
	}
	pending := make(map[string]bool, len(members))
	for _, m := range members {
		pending[m.ID] = true
	}
	for _, row := range rows {
		if !pending[row.TodoID] || row.TodoID == "" {
			return fmt.Errorf("%w: duplicate or unknown delivery_results todo_id", ErrBadBody)
		}
		if (row.Result != "delivered" && row.Result != "remaining") || strings.TrimSpace(row.Evidence) == "" {
			return fmt.Errorf("%w: each result must be delivered or remaining with evidence", ErrBadBody)
		}
		delete(pending, row.TodoID)
	}
	return nil
}

func (s *Service) deliveryScope(ctx context.Context, b *store.TodoBatch, in TodoBatchInput) (*store.DeliveryScope, error) {
	goal := strings.TrimSpace(in.Goal)
	if goal == "" {
		goal = "按本批交付请求逐项确认"
	}
	scope := &store.DeliveryScope{BatchID: b.ID, Goal: goal, Members: slices.Clone(b.Members)}
	for i, m := range scope.Members {
		t, err := s.todosRepo().Load(ctx, m.ID)
		if err != nil {
			return nil, mapLoadErr(err)
		}
		if t.BatchID != b.ID || t.OrgID != b.OrgID || t.BUID != b.BUID || t.DeletedAt != nil || !todo.IsBatchable(todo.Status(t.Status)) {
			return nil, todoBatchConflict("member_changed")
		}
		if in.MemberRevs != nil && in.MemberRevs[m.ID] != t.Rev {
			return nil, todoStateChanged(t.Rev, t.UpdatedBy, "")
		}
		scope.Members[i].Rev = t.Rev
		if !t.Restricted {
			scope.Members[i].Title = t.Title
		} else {
			scope.Members[i].Title = ""
		}
	}
	return scope, nil
}

type settlement struct {
	legacy   bool
	state    string
	terminal string
	results  []store.DeliveryResult
}

// A missing task or malformed snapshot is not evidence of success. Keep the
// batch running so that a later sweep can retry a failed read.
func (s *Service) settlementFor(ctx context.Context, b *store.TodoBatch) (settlement, bool) {
	if s.todoInstanceState != nil {
		state, ok := s.todoInstanceState(ctx, b.InstanceID)
		return settlement{state: state, legacy: true}, ok && instanceSettled(state)
	}
	if s.Store == nil {
		return settlement{}, false
	}
	wf, ok := s.Store.LoadWorkflow(b.InstanceID)
	if !ok || wf.OrgID != b.OrgID || wf.BUID != b.BUID || !instanceSettled(wf.State) {
		return settlement{}, false
	}
	// Check identity before *any* terminal outcome, including cancellation.
	scope := wf.DeliveryScope
	if scope == nil {
		if b.Goal != "" {
			return settlement{}, false
		}
	} else if scope.BatchID != b.ID || wf.WorkflowID != b.WorkflowID || scope.Goal != b.Goal || !slices.Equal(scope.Members, b.Members) {
		return settlement{}, false
	}
	out := settlement{state: wf.State, terminal: wf.TerminalTaskID, legacy: scope == nil}
	if wf.State != "completed" {
		return out, true
	}
	if scope != nil && (wf.TerminalTaskID == "" || wf.TerminalOutcome == "") {
		return settlement{}, false
	}
	if wf.TerminalOutcome != "" && wf.TerminalOutcome != store.OutcomeDone && wf.TerminalOutcome != store.OutcomeApproved {
		out.state = "rejected"
		return out, true
	}
	if out.legacy {
		return out, true
	}
	t, ok := s.Store.LoadTask(wf.TerminalTaskID)
	if !ok || t.WorkflowID != wf.ID || t.ID != wf.ID+":"+t.Key || t.State != store.TaskCompleted || t.Outcome != wf.TerminalOutcome || validateDeliveryRows(b.Members, t.DeliveryResults) != nil {
		return settlement{}, false
	}
	out.results = t.DeliveryResults
	return out, true
}

func checkCoverage(wf *store.Workflow, ids []string, settling bool) error {
	if len(ids) == 0 {
		return nil
	}
	if wf.DeliveryScope == nil || settling {
		return fmt.Errorf("%w: covered_todos is only for non-settling batch tasks", ErrBadBody)
	}
	valid := make(map[string]bool, len(wf.DeliveryScope.Members))
	for _, member := range wf.DeliveryScope.Members {
		valid[member.ID] = true
	}
	for _, id := range ids {
		if !valid[id] {
			return fmt.Errorf("%w: duplicate or unknown covered_todos entry", ErrBadBody)
		}
		delete(valid, id)
	}
	return nil
}
