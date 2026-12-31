package service

import (
	"context"
	"errors"
	"testing"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
)

func TestDeliveryItemValidation(t *testing.T) {
	scope := &store.DeliveryScope{Members: []store.TodoBatchMember{{ID: "a"}, {ID: "b"}}}
	wf := &store.Workflow{DeliveryScope: scope}
	graph := spec.Workflow{Transitions: []spec.Transition{{On: spec.EventPattern{Type: "task.completed", Node: "final", Outcome: "approved"}, Activate: spec.End}}}
	a := store.DeliveryResult{TodoID: "a", Result: "delivered", Evidence: "dev / AC1"}
	b := store.DeliveryResult{TodoID: "b", Result: "remaining", Evidence: "AC2 failed"}
	for name, rows := range map[string][]store.DeliveryResult{"missing": nil, "partial": {a}, "duplicate": {a, a}, "other": {a, {TodoID: "c", Result: "delivered", Evidence: "AC3"}}, "blank": {a, {TodoID: "b", Result: "remaining", Evidence: "  "}}, "bad": {a, {TodoID: "b", Result: "maybe", Evidence: "?"}}} {
		t.Run(name, func(t *testing.T) {
			if !errors.Is(checkDeliveryResults(wf, graph, "final", "approved", rows), ErrBadBody) {
				t.Fatal("invalid results accepted")
			}
		})
	}
	rows := []store.DeliveryResult{b, a}
	if err := checkDeliveryResults(wf, graph, "final", "approved", rows); err != nil {
		t.Fatal(err)
	}
	for _, outcome := range []string{"revise", "rejected"} {
		if err := checkDeliveryResults(wf, graph, "final", outcome, nil); err != nil {
			t.Fatal(err)
		}
		if err := checkDeliveryResults(wf, graph, "final", outcome, rows); err == nil {
			t.Fatal("results outside successful edge")
		}
	}
	if err := checkDeliveryResults(wf, graph, "other", "approved", rows); err == nil {
		t.Fatal("early settlement allowed")
	}
	if err := checkDeliveryResults(&store.Workflow{}, graph, "final", "approved", nil); err != nil {
		t.Fatal("legacy task blocked")
	}
	rejectedGraph := spec.Workflow{Transitions: []spec.Transition{{On: spec.EventPattern{Type: "task.completed", Node: "final", Outcome: "rejected"}, Activate: spec.End}}}
	if err := checkDeliveryResults(wf, rejectedGraph, "final", "rejected", nil); err != nil {
		t.Fatalf("refusal must end without a positive settlement: %v", err)
	}
	if checkDeliveryResults(wf, rejectedGraph, "final", "rejected", rows) == nil {
		t.Fatal("refusal must not report delivered items")
	}
}

func TestDeliveryMixedThenRetry(t *testing.T) {
	ctx := context.Background()
	f := newTodoFixture(t)
	f.svc.todoInstanceState = nil
	f.svc.seams = newAckFixture(t).svc.seams
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{ID: "flow", Tasks: []spec.Task{{ID: "final", Grant: "role:worker", Preset: "execute"}}, Transitions: []spec.Transition{{ID: "end", On: spec.EventPattern{Type: "task.completed", Node: "final", Outcome: "done"}, Activate: spec.End}}}, nil
	}
	a := f.schedulable(t, "u:a", "u:a", "bu1", "first")
	b := f.schedulable(t, "u:a", "u:a", "bu1", "second")
	start := func(v ...*TodoView) (*store.TodoBatch, string) {
		batch := f.batchWith(t, "u:a", "u:a", "bu1", v...)
		in := TodoBatchInput{WorkflowID: "flow", Goal: "验收通过"}
		scope, err := f.svc.deliveryScope(ctx, batch, in)
		if err != nil {
			t.Fatal(err)
		}
		f.svc.todoStarter = func(_ context.Context, org, unit, flow, actor string, _ map[string]any, _ map[string]spec.AssetBinding, key string) (*StartResult, error) {
			wf := &store.Workflow{ID: "wf_" + batch.ID, OrgID: org, BUID: unit, WorkflowID: flow, State: "running", DeliveryScope: scope, IdempotencyKey: key}
			if err := f.svc.Store.CreateWorkflow(wf); err != nil {
				t.Fatal(err)
			}
			if err := f.svc.Store.CreateTask(&store.Task{ID: wf.ID + ":final", WorkflowID: wf.ID, Key: "final", State: store.TaskInProgress, Assignee: "agent:a"}); err != nil {
				t.Fatal(err)
			}
			return &StartResult{Workflow: wf}, nil
		}
		started, err := f.svc.TodoBatchAct(ctx, "u:a", batch.ID, BatchStart, in)
		if err != nil {
			t.Fatal(err)
		}
		return started, started.InstanceID + ":final"
	}
	submit := func(id string, rows ...store.DeliveryResult) error {
		_, err := f.svc.SubmitDelivery(ctx, "u:a", id, "agent:a", "done", nil, "", "", rows, nil)
		return err
	}
	first, task := start(a, b)
	detail, err := f.svc.TaskDetail(ctx, "u:a", task)
	if err != nil || len(detail.DeliveryOutcomes) != 1 || detail.DeliveryOutcomes[0] != "done" || len(detail.Workflow.DeliveryScope.Members) != 2 {
		t.Fatalf("missing frozen scope: %+v %v", detail, err)
	}
	pass := store.DeliveryResult{TodoID: a.ID, Result: "delivered", Evidence: "dev / AC1"}
	left := store.DeliveryResult{TodoID: b.ID, Result: "remaining", Evidence: "AC2 not delivered"}
	if err := submit(task, pass); !errors.Is(err, ErrBadBody) {
		t.Fatalf("partial submit: %v", err)
	}
	current, _ := f.svc.Store.LoadTask(task)
	if current.State != store.TaskInProgress {
		t.Fatal("premature completion")
	}
	if err := submit(task, left, pass); err != nil {
		t.Fatal(err)
	}
	if err := submit(task, left, pass); err != nil {
		t.Fatal(err)
	}
	changed := left
	changed.Result = "delivered"
	if err := submit(task, changed, pass); !errors.Is(err, ErrConflict) {
		t.Fatalf("changed replay: %v", err)
	}
	get := func(id string) *store.Todo {
		r, err := f.repo.Load(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	state, _ := f.repo.LoadBatch(ctx, first.ID)
	if state.State != "partial" || get(a.ID).Status != "done" || get(b.ID).Status != "schedulable" || get(b.ID).BatchID != "" || get(b.ID).Delivery.Evidence != left.Evidence {
		t.Fatalf("mixed result: %+v %+v %+v", state, get(a.ID), get(b.ID))
	}
	second, task2 := start(b)
	f.svc.settleTodoBatch(ctx, first.InstanceID)
	if got := get(b.ID); got.BatchID != second.ID || got.Status != "delivering" {
		t.Fatal("late attempt overwrote retry")
	}
	changed.Evidence = "dev / AC2"
	if err := submit(task2, changed); err != nil {
		t.Fatal(err)
	}
	rows, err := f.svc.TodoHistory(ctx, "u:a", b.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]string{}
	for _, r := range rows {
		if r.Action == "settle" {
			seen[r.Detail["instance_id"].(string)] = r.Detail["evidence"].(string)
		}
	}
	if len(seen) != 2 || seen[first.InstanceID] != left.Evidence || seen[second.InstanceID] != changed.Evidence || get(b.ID).Status != "done" {
		t.Fatalf("lost history: %v", seen)
	}
}

func TestDeliveryCoverageAndRework(t *testing.T) {
	f := newAckFixture(t)
	ctx := context.Background()
	taskID := "wf_1:T1"
	scope := &store.DeliveryScope{BatchID: "b", Members: []store.TodoBatchMember{{ID: "one"}, {ID: "two"}}}
	f.port = store.NewMemPort()
	f.st = store.New(f.port)
	f.svc.Store = f.st
	f.wf.DeliveryScope = scope
	if err := f.st.CreateWorkflow(f.wf); err != nil {
		t.Fatal(err)
	}
	if err := f.st.CreateTask(&store.Task{ID: taskID, WorkflowID: f.wf.ID, Key: "T1", State: store.TaskInProgress, Assignee: "agent:a", Rounds: []store.TaskRound{{Round: 1}}}); err != nil {
		t.Fatal(err)
	}
	submit := func(ids ...string) error {
		_, err := f.svc.SubmitDelivery(ctx, "u:1", taskID, "agent:a", "done", nil, "", "", nil, ids)
		return err
	}
	for _, ids := range [][]string{{"one", "one"}, {"another-unit"}} {
		if !errors.Is(submit(ids...), ErrBadBody) {
			t.Fatal("bad coverage accepted")
		}
	}
	if err := submit("two"); err != nil {
		t.Fatal(err)
	}
	before := stateOf(t, f)
	if len(before.CoveredTodos) != 1 || before.CoveredTodos[0] != "two" {
		t.Fatal("missing task coverage")
	}
	bounce(t, f)
	after := stateOf(t, f)
	if len(after.CoveredTodos) != 0 || len(after.Rounds[0].CoveredTodos) != 1 || after.Rounds[0].CoveredTodos[0] != "two" {
		t.Fatal("rework lost or inherited stale coverage")
	}
	if checkCoverage(f.wf, []string{"two"}, true) == nil {
		t.Fatal("partial scope on final task")
	}
}

func TestScopedDeliveryAcrossUnits(t *testing.T) {
	for unit, flow := range map[string]string{"nanosec": "prd_delivery", "site": "site_sprint", "gtm": "content_cycle", "planning": "demand_cycle", "audit": "audit_cycle", "new-unit": "new-workflow"} {
		t.Run(unit, func(t *testing.T) {
			f := newTodoFixture(t)
			f.units["u:a/"+unit] = unit
			v := f.schedulable(t, "u:a", "u:a", unit, "deliver")
			batch := f.batchWith(t, "u:a", "u:a", unit, v)
			scope, err := f.svc.deliveryScope(context.Background(), batch, TodoBatchInput{WorkflowID: flow})
			if err != nil {
				t.Fatal(err)
			}
			wf := &store.Workflow{BUID: unit, WorkflowID: flow, DeliveryScope: scope}
			graph := spec.Workflow{ID: flow, Transitions: []spec.Transition{{On: spec.EventPattern{Type: "task.completed", Node: "finish", Outcome: "done"}, Activate: spec.End}}}
			if checkDeliveryResults(wf, graph, "finish", "done", nil) == nil {
				t.Fatal("missing item result accepted")
			}
			if err := checkDeliveryResults(wf, graph, "finish", "done", []store.DeliveryResult{{TodoID: v.ID, Result: "delivered", Evidence: "record"}}); err != nil {
				t.Fatal(err)
			}
			wf.DeliveryScope = nil
			if err := checkDeliveryResults(wf, graph, "finish", "done", nil); err != nil {
				t.Fatalf("independent run: %v", err)
			}
		})
	}
}
