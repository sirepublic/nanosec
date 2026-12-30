package service

import (
	"context"
	"errors"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
	"testing"
)

func TestReviewSnapshot(t *testing.T) {
	loc := func(seq int) *spec.Locator {
		return &spec.Locator{Type: "artifact", Artifact: &spec.ArtifactRef{ID: "w", Space: "s", Seq: seq}}
	}
	wf := &store.Workflow{AssetBindings: map[string]spec.AssetBinding{"design": {Read: loc(2)}}}
	def := &spec.Task{Reads: []spec.AssetRef{{Asset: "design"}}}
	task := &store.Task{ReadsPinned: map[string]int{"design": 3}}
	works := reviewWorks(wf, task, def, []AssetRevision{{Asset: "design", Revision: 2, Locator: loc(1)}, {Asset: "design", Revision: 3, Locator: loc(2)}, {Asset: "design", Revision: 4, Locator: loc(3)}})
	seen := &store.ReviewSnapshot{TaskID: "wf_1:R", Round: 1, Works: works}
	if len(works) != 1 || works[0].Revision != 3 || works[0].Seq != 2 || validateReview(works, seen, 1, "approved") != nil {
		t.Fatal("failed to bind v2")
	}
	if !errors.Is(validateReview(works, nil, 1, "approved"), ErrBadBody) || !errors.Is(validateReview(works, seen, 2, "approved"), ErrConflict) || validateReview(works, nil, 1, "revise") != nil {
		t.Fatal("incorrect missing or prior review handling")
	}
	next := reviewWorks(wf, task, def, []AssetRevision{{Asset: "design", Revision: 3, Locator: loc(3)}})
	if !errors.Is(validateReview(next, seen, 1, "approved"), ErrConflict) {
		t.Fatal("accepted old tab after resubmission")
	}
	next[0].Seq = 0
	seen.Works = next
	if validateReview(next, seen, 1, "approved") == nil || validateReview(next, seen, 1, "revise") != nil {
		t.Fatal("unspecified version must allow return but not approval")
	}
}
func TestReviewFeedbackToAuthor(t *testing.T) {
	f := newAckFixture(t)
	ctx := context.Background()
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{Tasks: []spec.Task{{ID: "T1", Grant: "role:worker"}, {ID: "R", Preset: "review", Grant: "role:owner"}}, Transitions: []spec.Transition{{ID: "back", On: spec.EventPattern{Type: "task.completed", Node: "R", Outcome: "revise"}, Activate: "T1"}}}, nil
	}
	if err := f.st.UpdateTask("wf_1:T1", store.TaskReady, 0, func(cur *store.Task) { cur.State = store.TaskCompleted }); err != nil {
		t.Fatal(err)
	}
	if err := f.st.CreateTask(&store.Task{ID: "wf_1:R", WorkflowID: "wf_1", Key: "R", State: store.TaskReady, Assignee: "u:1", Rounds: []store.TaskRound{{Round: 1}}}); err != nil {
		t.Fatal(err)
	}
	submit := func(comment string) error {
		_, err := f.svc.SubmitTask(ctx, "u:1", "wf_1:R", "u:1", "revise", nil, comment, "")
		return err
	}
	if !errors.Is(submit(" "), ErrBadBody) {
		t.Fatal("empty comment")
	}
	if err := submit("只补错误态"); err != nil {
		t.Fatal(err)
	}
	if r := lastRound(stateOf(t, f)); r.Feedback != "只补错误态" || r.Round != 2 {
		t.Fatalf("wrong rework: %+v", r)
	}
}

func TestTaskDetailPinsArtifactReviewSnapshot(t *testing.T) {
	f := newAckFixture(t)
	ctx := context.Background()
	revision := []AssetRevision{{Asset: "design", Revision: 7, Locator: &spec.Locator{Type: "artifact", Artifact: &spec.ArtifactRef{Space: "s", ID: "w", Seq: 2}}}}
	f.svc.revisionsFn = func(context.Context, string) ([]AssetRevision, error) { return revision, nil }
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{Tasks: []spec.Task{{ID: "T1", Grant: "role:worker", Preset: "review", Reads: []spec.AssetRef{{Asset: "design"}}}}}, nil
	}
	task, _ := f.st.LoadTask("wf_1:T1")
	if err := f.st.UpdateTask(task.ID, task.State, task.Seq, func(row *store.Task) { row.State = store.TaskReady; row.Assignee = "u:1" }); err != nil {
		t.Fatal(err)
	}
	detail, err := f.svc.TaskDetail(ctx, "u:1", task.ID)
	if err != nil {
		t.Fatal(err)
	}
	if detail.Review == nil || detail.Review.Round != 1 || len(detail.Review.Works) != 1 {
		t.Fatalf("missing pinned review: %+v", detail.Review)
	}
	revision = append(revision, AssetRevision{Asset: "design", Revision: 8, Locator: &spec.Locator{Type: "artifact", Artifact: &spec.ArtifactRef{Space: "s", ID: "w", Seq: 3}}})
	if _, err := f.svc.SubmitDelivery(ctx, "u:1", task.ID, "u:1", "approved", nil, "", "", nil, nil, detail.Review); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale tab: %v", err)
	}
	fresh, err := f.svc.TaskDetail(ctx, "u:1", task.ID)
	if err != nil || fresh.Review.Works[0].Seq != 3 || fresh.Task.State != store.TaskReady {
		t.Fatalf("failed resubmission check: %v", err)
	}
	work := detail.Review.Works[0]
	if work.Asset != "design" || work.Revision != 7 || work.Space != "s" || work.ID != "w" || work.Seq != 2 {
		t.Fatalf("wrong review version: %+v", work)
	}
}

func TestReviewSnapshotBelongsToOneTask(t *testing.T) {
	f := newAckFixture(t)
	ctx := context.Background()
	f.svc.revisionsFn = func(context.Context, string) ([]AssetRevision, error) {
		return []AssetRevision{{Asset: "design", Revision: 2, Locator: &spec.Locator{Type: "artifact", Artifact: &spec.ArtifactRef{ID: "w", Seq: 4, Space: "s"}}}}, nil
	}
	def := func(id string) spec.Task {
		return spec.Task{ID: id, Grant: "role:owner", Preset: "review", Reads: []spec.AssetRef{{Asset: "design"}}}
	}
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{Tasks: []spec.Task{def("T1"), def("R")}}, nil
	}
	const id = "wf_1:R"
	if err := f.st.CreateTask(&store.Task{ID: id, WorkflowID: "wf_1", Key: "R", State: store.TaskReady, Assignee: "u:1", Rounds: []store.TaskRound{{Round: 1}}}); err != nil {
		t.Fatal(err)
	}
	get := func(key string) *store.ReviewSnapshot {
		d, err := f.svc.TaskDetail(ctx, "u:1", key)
		if err != nil || d.Review == nil {
			t.Fatalf("snapshot: %v", err)
		}
		return d.Review
	}
	other, own := get("wf_1:T1"), get(id)
	submit := func(snap *store.ReviewSnapshot, note string) error {
		_, err := f.svc.SubmitDelivery(ctx, "u:1", id, "u:1", "revise", nil, note, "", nil, nil, snap)
		return err
	}
	if err := submit(other, "adjust layout"); !errors.Is(err, ErrConflict) {
		t.Errorf("different task with same work: %v", err)
	}
	if err := submit(own, "adjust layout"); err != nil {
		t.Fatal(err)
	}
	if err := submit(own, "adjust layout"); err != nil {
		t.Fatal(err)
	}
	if err := submit(own, "different note"); !errors.Is(err, ErrConflict) {
		t.Errorf("changed comment replay: %v", err)
	}
	if err := submit(other, "adjust layout"); !errors.Is(err, ErrConflict) {
		t.Errorf("foreign snapshot replay: %v", err)
	}
	own.Round++
	if err := submit(own, "adjust layout"); !errors.Is(err, ErrConflict) {
		t.Errorf("wrong round replay: %v", err)
	}
}
