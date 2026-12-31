package service

import (
	"context"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
	"testing"
)

// Use the real workflow store, not the status-only stub. Old instances have
// no delivery scope; a missing scope on a new batch is not a legacy signal.
func TestBatchSettlementIsolation(t *testing.T) {
	for _, tc := range []struct {
		name, outcome       string
		scoped, missing     bool
		wantTodo, wantBatch string
	}{
		{"legacy", "", false, false, "done", "done"},
		{"legacy-rejected", "rejected", false, false, "schedulable", "rejected"},
		{"rejected", "rejected", true, false, "schedulable", "rejected"},
		{"missing-scope", "approved", true, true, "delivering", "running"},
		{"wrong-batch", "rejected", true, false, "delivering", "running"},
		{"missing-evidence", "approved", true, false, "delivering", "running"},
		{"wrong-workflow", "rejected", true, false, "delivering", "running"},
		{"wrong-goal", "rejected", true, false, "delivering", "running"},
		{"wrong-members", "rejected", true, false, "delivering", "running"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			f := newTodoFixture(t)
			f.svc.todoInstanceState = nil
			v := f.schedulable(t, "u:a", "u:a", "bu1", "check")
			b := f.batchWith(t, "u:a", "u:a", "bu1", v)
			wf := &store.Workflow{ID: "wf_test", OrgID: b.OrgID, BUID: b.BUID, WorkflowID: "flow", State: "completed", TerminalOutcome: tc.outcome}
			if tc.scoped {
				scope, err := f.svc.deliveryScope(ctx, b, TodoBatchInput{WorkflowID: "flow"})
				if err != nil {
					t.Fatal(err)
				}
				b.Members, b.Goal = scope.Members, scope.Goal
				if !tc.missing {
					wf.DeliveryScope = scope
				}
				if tc.name == "wrong-workflow" {
					wf.WorkflowID = "unrelated"
				}
				if tc.name == "wrong-goal" {
					scope.Goal = "another goal"
				}
				if tc.name == "wrong-members" {
					scope.Members = []store.TodoBatchMember{{ID: "different"}}
				}
				if tc.name == "wrong-batch" {
					scope.BatchID = "other"
				}
				wf.TerminalTaskID = wf.ID + ":review"
				if err := f.svc.Store.CreateTask(&store.Task{ID: wf.TerminalTaskID, WorkflowID: wf.ID, Key: "review", State: store.TaskCompleted, Outcome: tc.outcome}); err != nil {
					t.Fatal(err)
				}
			}
			if err := f.svc.Store.CreateWorkflow(wf); err != nil {
				t.Fatal(err)
			}
			b.State, b.InstanceID, b.WorkflowID, b.StartedAt = "running", wf.ID, "flow", &f.now
			if err := f.repo.SaveBatch(ctx, b); err != nil {
				t.Fatal(err)
			}
			if err := f.svc.markDelivering(ctx, b, wf.ID, wf.WorkflowID, "u:a", f.now); err != nil {
				t.Fatal(err)
			}
			f.svc.sweepTodos(ctx)
			f.svc.sweepTodos(ctx)
			got, _ := f.repo.Load(ctx, v.ID)
			batch, _ := f.repo.LoadBatch(ctx, b.ID)
			if got.Status != tc.wantTodo || batch.State != tc.wantBatch || (got.BatchID == "") != (tc.wantTodo == "schedulable") {
				t.Fatalf("todo=%s, batch=%s, link=%q", got.Status, batch.State, got.BatchID)
			}
			if tc.name == "rejected" && (got.Delivery.Result != "rejected" || got.Delivery.SettledAt == nil) {
				t.Fatal("lost refusal record")
			}
		})
	}
}

func TestLaterFinalTaskDoesNotReuseEarlierIntermediateOutcome(t *testing.T) {
	wf := &store.Workflow{DeliveryScope: &store.DeliveryScope{BatchID: "b", Members: []store.TodoBatchMember{{ID: "todo"}}}}
	graph := spec.Workflow{Transitions: []spec.Transition{{On: spec.EventPattern{Type: "task.completed", Node: "step", Outcome: "approved"}, Activate: "next"}, {On: spec.EventPattern{Type: "task.completed", Node: "final", Outcome: "approved"}, Activate: spec.End}}}
	if checkDeliveryResults(wf, graph, "step", "approved", []store.DeliveryResult{{TodoID: "todo", Result: "delivered", Evidence: "early"}}) == nil {
		t.Fatal("intermediate step settled")
	}
	if checkDeliveryResults(wf, graph, "final", "approved", []store.DeliveryResult{{TodoID: "todo", Result: "delivered", Evidence: "final"}}) != nil {
		t.Fatal("final settlement rejected")
	}
}

func TestBatchStartSnapshotsGoalAndIsolatesLegacyRun(t *testing.T) {
	f := newTodoFixture(t)
	ctx := context.Background()
	v := f.schedulable(t, "u:a", "u:a", "bu1", "scope")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	var gotGoal string
	f.svc.todoStarter = func(_ context.Context, org, unit, flow, actor string, _ map[string]any, _ map[string]spec.AssetBinding, _ string) (*StartResult, error) {
		wf := &store.Workflow{ID: "wf_scoped", OrgID: org, BUID: unit, WorkflowID: flow, State: "running"}
		return &StartResult{Workflow: wf}, nil
	}
	_, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "flow", Goal: "new scoped goal"})
	if err != nil {
		t.Fatal(err)
	}
	started, _ := f.repo.LoadBatch(ctx, b.ID)
	gotGoal = started.Goal
	if gotGoal != "new scoped goal" {
		t.Fatalf("goal not recorded: %q", gotGoal)
	}
	wf := &store.Workflow{ID: "wf_scoped", OrgID: b.OrgID, BUID: b.BUID, WorkflowID: "flow", State: "completed", TerminalOutcome: "rejected", TerminalTaskID: "wf_scoped:R", DeliveryScope: &store.DeliveryScope{BatchID: b.ID, Goal: gotGoal, Members: started.Members}}
	if err := f.svc.Store.CreateWorkflow(wf); err != nil {
		t.Fatal(err)
	}
	if err := f.svc.Store.CreateTask(&store.Task{ID: wf.TerminalTaskID, WorkflowID: wf.ID, BUID: wf.BUID, Key: "R", State: store.TaskCompleted, Outcome: "rejected"}); err != nil {
		t.Fatal(err)
	}
	f.svc.todoInstanceState = nil
	f.svc.settleTodoBatch(ctx, wf.ID)
	todoRow, _ := f.repo.Load(ctx, v.ID)
	batch, _ := f.repo.LoadBatch(ctx, b.ID)
	if todoRow.Status != "schedulable" || batch.State != "rejected" || todoRow.BatchID != "" || todoRow.Delivery.Result != "rejected" || todoRow.Delivery.Goal != gotGoal {
		t.Fatalf("rejected proposal did not release the todo: %s %s", todoRow.Status, batch.State)
	}
}
