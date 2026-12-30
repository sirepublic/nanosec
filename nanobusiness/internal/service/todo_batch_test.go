package service

import (
	"context"
	"testing"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/todo"
)

func (f *todoFixture) batchWith(t *testing.T, principal, org, bu string, todos ...*TodoView) *store.TodoBatch {
	t.Helper()
	b, err := f.svc.TodoBatchCreate(context.Background(), principal, org, bu, "batch", nil)
	if err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 0, len(todos))
	for _, v := range todos {
		ids = append(ids, v.ID)
	}
	out, err := f.svc.TodoBatchAct(context.Background(), principal, b.ID, BatchAdd, TodoBatchInput{MemberIDs: ids})
	if err != nil {
		t.Fatalf("add %v: %v", ids, err)
	}
	return out
}

func TestTodoBatch_OnlySchedulable(t *testing.T) {
	f := newTodoFixture(t)
	fresh := f.create(t, "u:a", "u:a", "bu1", "still triage")
	b, err := f.svc.TodoBatchCreate(context.Background(), "u:a", "u:a", "bu1", "b", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchAdd, TodoBatchInput{MemberIDs: []string{fresh.ID}})
	wantCode(t, err, CodeTodoBatch)
}

func TestTodoBatch_OneUncancelled(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "one batch only")
	f.batchWith(t, "u:a", "u:a", "bu1", v)
	second, err := f.svc.TodoBatchCreate(context.Background(), "u:a", "u:a", "bu1", "second", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.svc.TodoBatchAct(context.Background(), "u:a", second.ID, BatchAdd, TodoBatchInput{MemberIDs: []string{v.ID}})
	wantCode(t, err, CodeTodoBatch)
}

// AC-27 asks for two different answers: the unit giving the todo away and the
// unit it is going to both fail, but with their own side.
func TestTodoBatchAdd_PendingTargetSide(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "pending to b")
	f.act(t, "u:a", v.ID, todo.ActionTransfer, TodoActionInput{Reason: "belongs there", TargetUnit: "u:b/bu2"})
	b, err := f.svc.TodoBatchCreate(context.Background(), "u:b", "u:b", "bu2", "target batch", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.svc.TodoBatchAct(context.Background(), "u:b", b.ID, BatchAdd, TodoBatchInput{MemberIDs: []string{v.ID}})
	p, ok := asProblem(err)
	if !ok || p.Code != CodeTodoTransfer || p.Params["side"] != "target" {
		t.Fatalf("target side conflict = %v", err)
	}
}

func TestTodoBatch_FrozenIsImmutable(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "freeze me")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	frozen, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchFreeze, TodoBatchInput{})
	if err != nil {
		t.Fatal(err)
	}
	if frozen.State != "frozen" || frozen.FrozenBy != "u:a" {
		t.Fatalf("freeze = %s by %s", frozen.State, frozen.FrozenBy)
	}
	for _, action := range []BatchAction{BatchRename, BatchAdd, BatchRemove} {
		_, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, action, TodoBatchInput{
			Name: "renamed", MemberIDs: []string{v.ID},
		})
		if code, ok := asProblem(err); !ok || code.Code != CodeTodoBatch {
			t.Fatalf("%s on a frozen batch = %v", action, err)
		}
	}
}

func TestTodoBatch_CancelReturnsMembers(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "cancel me")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	_, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchCancel, TodoBatchInput{})
	wantCode(t, err, CodeTodoReason)
	cancelled, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchCancel, TodoBatchInput{Reason: "scope changed"})
	if err != nil {
		t.Fatal(err)
	}
	if cancelled.State != "cancelled" || cancelled.EndReason != "scope changed" {
		t.Fatalf("cancel = %s %q", cancelled.State, cancelled.EndReason)
	}
	got, _ := f.repo.Load(context.Background(), v.ID)
	if got.BatchID != "" || got.Status != string(todo.StatusSchedulable) {
		t.Fatalf("member after cancel = batch %q status %s", got.BatchID, got.Status)
	}
	hasBatchRecord := false
	for _, c := range got.ChangeLog {
		if c.Kind == "batch" && c.Action == string(BatchCancel) {
			hasBatchRecord = true
		}
	}
	if !hasBatchRecord {
		t.Fatal("cancel did not record the member's release")
	}
}

func TestTodoBatch_StartChecksInputsFirst(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "start me")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	if _, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchFreeze, TodoBatchInput{}); err != nil {
		t.Fatal(err)
	}
	f.missingParams = []string{"project"}
	_, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "wf"})
	p, ok := asProblem(err)
	if !ok || p.Code != "bad_parameter" || p.Params["missing_parameters"] == nil {
		t.Fatalf("missing parameter = %v", err)
	}
	if f.startCalls != 0 {
		t.Fatal("the starter ran before the input check")
	}
	f.missingParams = nil
	f.missingBindings = []string{"spec(unit)"}
	_, err = f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "wf"})
	p, ok = asProblem(err)
	if !ok || p.Code != "bindings_missing" || p.Params["missing_assets"] == nil {
		t.Fatalf("missing binding = %v", err)
	}
	if f.startCalls != 0 {
		t.Fatal("the starter ran without the bindings")
	}
}

func TestTodoBatch_StartSetsDeliveringAndSettlesToDone(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "deliver me")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	if _, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchFreeze, TodoBatchInput{}); err != nil {
		t.Fatal(err)
	}
	started, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "prd_delivery"})
	if err != nil {
		t.Fatal(err)
	}
	if started.State != "running" || started.InstanceID == "" || started.StartedBy != "u:a" || started.StartedAt == nil {
		t.Fatalf("started = %+v", started)
	}
	if f.startCalls != 1 {
		t.Fatalf("starter calls = %d", f.startCalls)
	}
	got, _ := f.repo.Load(context.Background(), v.ID)
	if got.Status != string(todo.StatusDelivering) || got.Delivery == nil || got.Delivery.InstanceID != started.InstanceID {
		t.Fatalf("member after start = %s %+v", got.Status, got.Delivery)
	}
	// Starting again is refused and never produces a second run. The reason says
	// "started", so the UI can point at the run instead of "not frozen".
	_, err = f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "prd_delivery"})
	if p, ok := asProblem(err); !ok || p.Code != CodeTodoBatch || p.Params["reason"] != "started" {
		t.Fatalf("second start = %v", err)
	}
	if f.startCalls != 1 {
		t.Fatal("the second start ran the starter")
	}

	f.instances[started.InstanceID] = "completed"
	f.svc.settleTodoBatch(context.Background(), started.InstanceID)
	done, err := f.svc.TodoBatchGet(context.Background(), "u:a", b.ID)
	if err != nil {
		t.Fatal(err)
	}
	if done.State != "done" || done.SettledAt == nil {
		t.Fatalf("settle = %s", done.State)
	}
	finished, _ := f.repo.Load(context.Background(), v.ID)
	if finished.Status != string(todo.StatusDone) {
		t.Fatalf("member after completion = %s", finished.Status)
	}
	// Idempotent: a second settlement changes nothing.
	before := finished.Rev
	f.svc.settleTodoBatch(context.Background(), started.InstanceID)
	again, _ := f.repo.Load(context.Background(), v.ID)
	if again.Rev != before {
		t.Fatalf("the second settlement moved rev %d -> %d", before, again.Rev)
	}
}

func TestTodoBatch_SettleCancelledReturnsToSchedulable(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "cancel the run")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	if _, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchFreeze, TodoBatchInput{}); err != nil {
		t.Fatal(err)
	}
	started, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "wf"})
	if err != nil {
		t.Fatal(err)
	}
	f.instances[started.InstanceID] = "cancelled"
	f.svc.settleTodoBatch(context.Background(), started.InstanceID)
	got, _ := f.repo.Load(context.Background(), v.ID)
	if got.Status != string(todo.StatusSchedulable) {
		t.Fatalf("member after a cancelled run = %s", got.Status)
	}
	settled, _ := f.svc.TodoBatchGet(context.Background(), "u:a", b.ID)
	if settled.State != "cancelled" || settled.EndReason != "instance_cancelled" {
		t.Fatalf("batch = %s %q", settled.State, settled.EndReason)
	}
}

func TestTodoSweep_UnsettledByTick(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "sweep me")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	if _, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchFreeze, TodoBatchInput{}); err != nil {
		t.Fatal(err)
	}
	started, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "wf"})
	if err != nil {
		t.Fatal(err)
	}
	// The completion hook "did not run": only the instance state changed.
	f.instances[started.InstanceID] = "completed"
	f.svc.sweepTodos(context.Background())
	settled, _ := f.svc.TodoBatchGet(context.Background(), "u:a", b.ID)
	if settled.State != "done" {
		t.Fatalf("the sweep left the batch %s", settled.State)
	}
	got, _ := f.repo.Load(context.Background(), v.ID)
	if got.Status != string(todo.StatusDone) {
		t.Fatalf("the sweep left the member %s", got.Status)
	}
}

func TestTodoDelete_BlockedInsideABatch(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "do not delete")
	f.batchWith(t, "u:a", "u:a", "bu1", v)
	err := f.svc.TodoDelete(context.Background(), "u:a", v.ID)
	wantCode(t, err, CodeTodoBatch)
}

// F1: the sweep runs every second, so it must not touch a batch whose run is
// still alive. "Whatever is not completed" would cancel the batch within a tick
// of starting it (FR-9 / AC-33/35/36).
func TestTodoSettle_LeavesLiveRunsAlone(t *testing.T) {
	f := newTodoFixture(t)
	v := f.schedulable(t, "u:a", "u:a", "bu1", "still running")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	if _, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchFreeze, TodoBatchInput{}); err != nil {
		t.Fatal(err)
	}
	started, err := f.svc.TodoBatchAct(context.Background(), "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "wf"})
	if err != nil {
		t.Fatal(err)
	}
	for _, live := range []string{"running", "blocked", "waiting_child", ""} {
		f.instances[started.InstanceID] = live
		f.svc.settleTodoBatch(context.Background(), started.InstanceID)
		got, _ := f.svc.TodoBatchGet(context.Background(), "u:a", b.ID)
		if got.State != "running" {
			t.Fatalf("a %q run settled the batch to %s", live, got.State)
		}
		member, _ := f.repo.Load(context.Background(), v.ID)
		if member.Status != string(todo.StatusDelivering) {
			t.Fatalf("a %q run moved the member to %s", live, member.Status)
		}
	}
	// The fallback sweep must not repair what is not broken either.
	f.svc.sweepTodos(context.Background())
	if got, _ := f.svc.TodoBatchGet(context.Background(), "u:a", b.ID); got.State != "running" {
		t.Fatalf("the sweep settled a live batch to %s", got.State)
	}
	// A failed run is terminal, and not "completed", so its members go back.
	f.instances[started.InstanceID] = "failed"
	f.svc.settleTodoBatch(context.Background(), started.InstanceID)
	if got, _ := f.svc.TodoBatchGet(context.Background(), "u:a", b.ID); got.State != "cancelled" || got.EndReason != "instance_failed" {
		t.Fatalf("a failed run = %s %q", got.State, got.EndReason)
	}
	member, _ := f.repo.Load(context.Background(), v.ID)
	if member.Status != string(todo.StatusSchedulable) {
		t.Fatalf("a failed run left the member %s", member.Status)
	}
}

func TestDeliveryOwnerStartsOpenAfterValidation(t *testing.T) {
	f := newTodoFixture(t)
	ctx := context.Background()
	v := f.schedulable(t, "u:a", "u:a", "bu1", "scope")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	in := TodoBatchInput{WorkflowID: "delivery"}
	f.missingBindings = []string{"request"}
	_, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchStart, in)
	if p, ok := asProblem(err); !ok || p.Code != "bindings_missing" {
		t.Fatalf("invalid start: %v", err)
	}
	fresh, _ := f.repo.LoadBatch(ctx, b.ID)
	if fresh.State != "open" || f.startCalls != 0 {
		t.Fatal("bad input froze batch")
	}
	f.missingBindings = nil
	started, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchStart, in)
	if err != nil || started.FrozenAt == nil || started.InstanceID == "" {
		t.Fatalf("start: %+v %v", started, err)
	}
}

func TestDeliveryCancelledMemberCanJoinNewBatch(t *testing.T) {
	f := newTodoFixture(t)
	ctx := context.Background()
	v := f.schedulable(t, "u:a", "u:a", "bu1", "retry")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	_, _ = f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchFreeze, TodoBatchInput{})
	started, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "delivery"})
	if err != nil {
		t.Fatal(err)
	}
	f.instances[started.InstanceID] = "cancelled"
	f.svc.sweepTodos(ctx)
	got, _ := f.repo.Load(ctx, v.ID)
	if got.BatchID != "" || got.Delivery == nil || got.Delivery.SettledAt == nil {
		t.Fatal("cancelled delivery must release membership but keep evidence")
	}
}

func TestDeliveryTerminalOutcome(t *testing.T) {
	for _, outcome := range []string{store.OutcomeRejected, store.OutcomeApproved, store.OutcomeDone} {
		t.Run(outcome, func(t *testing.T) {
			f := newTodoFixture(t)
			ctx := context.Background()
			v := f.schedulable(t, "u:a", "u:a", "bu1", "decision")
			b := f.batchWith(t, "u:a", "u:a", "bu1", v)
			started, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "delivery"})
			if err != nil {
				t.Fatal(err)
			}
			// Recreate a pre-upgrade batch (no persisted scope or goal).
			if err := f.repo.CASBatch(ctx, started.ID, started.Rev, func(row *store.TodoBatch) { row.Goal = "" }); err != nil {
				t.Fatal(err)
			}
			f.svc.todoInstanceState = nil
			id := started.InstanceID
			if err := f.svc.Store.CreateWorkflow(&store.Workflow{ID: id, OrgID: "u:a", BUID: "bu1", State: "running"}); err != nil {
				t.Fatal(err)
			}
			if err := f.svc.Store.CompleteWorkflow(id, outcome, ""); err != nil {
				t.Fatal(err)
			}
			f.svc.sweepTodos(ctx)
			f.svc.sweepTodos(ctx)
			got, _ := f.repo.Load(ctx, v.ID)
			want := todo.StatusDone
			if outcome == store.OutcomeRejected {
				want = todo.StatusSchedulable
				settled, _ := f.svc.TodoBatchGet(ctx, "u:a", b.ID)
				if got.BatchID != "" || settled.State != "rejected" {
					t.Fatal("rejection did not return item for an explicit next decision")
				}
			}
			if got.Status != string(want) {
				t.Fatalf("%s: %s", outcome, got.Status)
			}
		})
	}
}

func TestDeliveryStaleMembership(t *testing.T) {
	f := newTodoFixture(t)
	ctx := context.Background()
	v := f.schedulable(t, "u:a", "u:a", "bu1", "first")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	old := b.Rev
	other := f.schedulable(t, "u:a", "u:a", "bu1", "second")
	if _, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchAdd, TodoBatchInput{MemberIDs: []string{other.ID}}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "delivery", ExpectedRev: &old}); err == nil || f.startCalls != 0 {
		t.Fatalf("stale batch started: %v", err)
	}
}

type failMemberOnce struct {
	todoRepo
	member string
}

func (r *failMemberOnce) CAS(ctx context.Context, id string, rev int64, apply func(*store.Todo)) error {
	if id == r.member {
		r.member = ""
		return ErrConflict
	}
	return r.todoRepo.CAS(ctx, id, rev, apply)
}

func TestDeliverySweepRepairsPartialMemberWrite(t *testing.T) {
	ctx := context.Background()
	for _, phase := range []string{"start", "settle"} {
		t.Run(phase, func(t *testing.T) {
			f := newTodoFixture(t)
			a := f.schedulable(t, "u:a", "u:a", "bu1", "a")
			b := f.schedulable(t, "u:a", "u:a", "bu1", "b")
			batch := f.batchWith(t, "u:a", "u:a", "bu1", a, b)
			fail := &failMemberOnce{todoRepo: f.repo}
			f.svc.todos = fail
			if phase == "start" {
				fail.member = b.ID
			}
			_, err := f.svc.TodoBatchAct(ctx, "u:a", batch.ID, BatchStart, TodoBatchInput{WorkflowID: "delivery"})
			if err != nil {
				t.Fatalf("start: %v", err)
			}
			started, _ := f.repo.LoadBatch(ctx, batch.ID)
			if phase == "start" {
				second, _ := f.repo.Load(ctx, b.ID)
				if second.Delivery != nil || started.InstanceID == "" {
					t.Fatal("expected running batch with one missing link")
				}
			}
			if phase == "settle" {
				fail.member = b.ID
				f.instances[started.InstanceID] = "completed"
			}
			f.svc.sweepTodos(ctx)
			partial, _ := f.repo.LoadBatch(ctx, batch.ID)
			if partial.State != "running" {
				t.Fatalf("premature settlement: %s", partial.State)
			}
			first, _ := f.repo.Load(ctx, a.ID)
			f.instances[started.InstanceID] = "completed"
			f.svc.sweepTodos(ctx)
			got, _ := f.repo.LoadBatch(ctx, batch.ID)
			if got.State != "done" || f.startCalls != 1 {
				t.Fatalf("batch=%s starts=%d", got.State, f.startCalls)
			}
			for _, item := range []*TodoView{a, b} {
				v, _ := f.repo.Load(ctx, item.ID)
				if v.Status != "done" || v.Delivery == nil || v.Delivery.InstanceID != started.InstanceID {
					t.Fatalf("member: %+v", v)
				}
				if phase == "settle" && v.ID == a.ID && v.Rev != first.Rev {
					t.Fatal("first member settled twice")
				}
			}
		})
	}
}

func TestDeliveryRejectsEditedTodoBeforeFreeze(t *testing.T) {
	f := newTodoFixture(t)
	ctx := context.Background()
	v := f.schedulable(t, "u:a", "u:a", "bu1", "scope")
	b := f.batchWith(t, "u:a", "u:a", "bu1", v)
	member, _ := f.repo.Load(ctx, v.ID)
	if err := f.repo.CAS(ctx, v.ID, member.Rev, func(cur *store.Todo) { cur.Problem = "new scope" }); err != nil {
		t.Fatal(err)
	}
	_, err := f.svc.TodoBatchAct(ctx, "u:a", b.ID, BatchStart, TodoBatchInput{WorkflowID: "delivery", MemberRevs: map[string]int64{v.ID: member.Rev}})
	got, _ := f.repo.LoadBatch(ctx, b.ID)
	if err == nil || f.startCalls != 0 || got.State != "open" {
		t.Fatalf("stale scope: %v %+v", err, got)
	}
}
