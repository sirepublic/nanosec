package service

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
)

func routedServiceFixture(t *testing.T, route *spec.Route, transitions []spec.Transition) *ackFixture {
	t.Helper()
	f := newAckFixture(t)
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{
			ID: "flow",
			Tasks: []spec.Task{
				{ID: "T1", Grant: "role:worker", Preset: "execute", Route: route},
				{ID: "R2", Grant: "role:worker", Preset: "execute", Route: route},
				{ID: "D", Grant: "role:worker", Preset: "execute", Join: &spec.Join{Strategy: "any"}},
				{ID: "I", Grant: "role:worker", Preset: "execute", Join: &spec.Join{Strategy: "any"}},
			},
			Transitions: transitions,
		}, nil
	}
	if err := f.st.UpdateTask("wf_1:T1", store.TaskReady, 0, func(cur *store.Task) {
		cur.State = store.TaskInProgress
		cur.Assignee = "agent:a"
	}); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"D", "I"} {
		if err := f.st.CreateTask(&store.Task{ID: "wf_1:" + key, WorkflowID: "wf_1", OrgID: "u:1", BUID: "bu", Key: key, State: store.TaskPending}); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func routeTransitions() []spec.Transition {
	return []spec.Transition{
		{ID: "t_design", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "design", Activate: "D"},
		{ID: "t_direct", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "direct", Activate: "I", Skip: []string{"D"}},
		{ID: "t_d", On: spec.EventPattern{Type: "task.completed", Node: "D", Outcome: "done"}, Activate: "I"},
		{ID: "t_i", On: spec.EventPattern{Type: "task.completed", Node: "I", Outcome: "done"}, Activate: spec.End},
	}
}

func TestRouteSubmissionSkipsUnchosenBranch(t *testing.T) {
	ctx := context.Background()
	f := routedServiceFixture(t, &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}}, routeTransitions())
	submit := func(outcome string, a *Assessment) error {
		_, err := f.svc.SubmitAssessed(ctx, "u:1", "wf_1:T1", "agent:a", outcome, nil, "", "", nil, nil, a)
		return err
	}
	for name, a := range map[string]*Assessment{
		"missing":      nil,
		"unknown":      {Choice: "other", Reason: "no such path"},
		"blank reason": {Choice: "direct", Reason: "  "},
	} {
		if err := submit("done", a); !errors.Is(err, ErrBadBody) {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if got, _ := f.st.LoadTask("wf_1:T1"); got.State != store.TaskInProgress {
		t.Fatalf("invalid assessment completed the task: %s", got.State)
	}
	choice := &Assessment{Choice: "direct", Reason: "纯内部修复，无需设计"}
	if err := submit("done", choice); err != nil {
		t.Fatal(err)
	}
	r, _ := f.st.LoadTask("wf_1:T1")
	if r.State != store.TaskCompleted || r.Route != "direct" || r.SuggestedRoute != "direct" || r.RouteReason != choice.Reason {
		t.Fatalf("route not recorded: %+v", r)
	}
	d, _ := f.st.LoadTask("wf_1:D")
	if d.State != store.TaskSkipped || !strings.Contains(d.SkipReason, "T1 → direct") {
		t.Fatalf("unchosen branch not skipped: %+v", d)
	}
	i, _ := f.st.LoadTask("wf_1:I")
	if i.State != store.TaskReady {
		t.Fatalf("chosen branch not activated: %s", i.State)
	}
	events := f.port.Events("wf_1")
	foundSkip := false
	for _, ev := range events {
		if ev.Type == "task.skipped" && ev.Node == "D" {
			foundSkip = true
		}
		if ev.Type == "task.completed" && ev.Node == "T1" && ev.Route != "direct" {
			t.Fatalf("completed event lost route: %+v", ev)
		}
	}
	if !foundSkip {
		t.Fatal("no task.skipped event")
	}
	// Exact replay is idempotent; a changed answer is a new decision.
	if err := submit("done", choice); err != nil {
		t.Fatalf("replay rejected: %v", err)
	}
	if err := submit("done", &Assessment{Choice: "design", Reason: choice.Reason}); !errors.Is(err, ErrConflict) {
		t.Fatalf("changed choice replay: %v", err)
	}
	if err := submit("done", &Assessment{Choice: "direct", Reason: "another reason"}); !errors.Is(err, ErrConflict) {
		t.Fatalf("changed reason replay: %v", err)
	}
	if err := submit("done", nil); !errors.Is(err, ErrConflict) {
		t.Fatalf("missing replay assessment: %v", err)
	}
	// Finish the chosen branch.
	if err := f.st.UpdateTask("wf_1:I", store.TaskReady, i.Seq, func(cur *store.Task) {
		cur.State = store.TaskInProgress
		cur.Assignee = "agent:a"
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.SubmitTask(ctx, "u:1", "wf_1:I", "agent:a", "done", nil, "", ""); err != nil {
		t.Fatal(err)
	}
	wf, _ := f.st.LoadWorkflow("wf_1")
	if wf.State != "completed" || wf.TerminalOutcome != store.OutcomeDone {
		t.Fatalf("workflow did not close on chosen branch: %+v", wf)
	}
}

func TestRouteShadowRecordsSuggestionOnly(t *testing.T) {
	f := routedServiceFixture(t, &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}, Shadow: "design"}, routeTransitions())
	_, err := f.svc.SubmitAssessed(context.Background(), "u:1", "wf_1:T1", "agent:a", "done", nil, "", "", nil, nil,
		&Assessment{Choice: "direct", Reason: "看起来不用设计"})
	if err != nil {
		t.Fatal(err)
	}
	r, _ := f.st.LoadTask("wf_1:T1")
	if r.Route != "design" || r.SuggestedRoute != "direct" || r.RouteReason != "看起来不用设计" {
		t.Fatalf("shadow did not keep the path: %+v", r)
	}
	if d, _ := f.st.LoadTask("wf_1:D"); d.State != store.TaskReady {
		t.Fatalf("shadow path did not continue: %s", d.State)
	}
	if i, _ := f.st.LoadTask("wf_1:I"); i.State != store.TaskPending {
		t.Fatalf("shadow took the suggestion: %s", i.State)
	}
}

func TestRouteInheritedFromEarlierAssessment(t *testing.T) {
	ctx := context.Background()
	route := &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}}
	transitions := []spec.Transition{
		{ID: "t_design", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "design", Activate: "D"},
		{ID: "t_direct", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "direct", Activate: "I"},
		{ID: "r2_design", On: spec.EventPattern{Type: "task.completed", Node: "R2", Outcome: "done"}, Route: "design", Activate: "D"},
		{ID: "r2_direct", On: spec.EventPattern{Type: "task.completed", Node: "R2", Outcome: "done"}, Route: "direct", Activate: "I"},
	}
	f := routedServiceFixture(t, route, transitions)
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{
			ID: "flow",
			Tasks: []spec.Task{
				{ID: "T1", Grant: "role:worker", Preset: "execute", Route: route},
				{ID: "R2", Grant: "role:worker", Preset: "execute", Route: &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}, From: "T1"}},
				{ID: "D", Grant: "role:worker", Preset: "execute", Join: &spec.Join{Strategy: "any"}},
				{ID: "I", Grant: "role:worker", Preset: "execute", Join: &spec.Join{Strategy: "any"}},
			},
			Transitions: transitions,
		}, nil
	}
	// First decision was made and stored on T1.
	if err := f.st.UpdateTask("wf_1:T1", store.TaskInProgress, 1, func(cur *store.Task) {
		cur.State, cur.Outcome = store.TaskCompleted, store.OutcomeDone
		cur.Route, cur.SuggestedRoute, cur.RouteReason = "direct", "direct", "无需设计"
	}); err != nil {
		t.Fatal(err)
	}
	if err := f.st.CreateTask(&store.Task{ID: "wf_1:R2", WorkflowID: "wf_1", OrgID: "u:1", BUID: "bu", Key: "R2", State: store.TaskInProgress, Assignee: "agent:a", Rounds: []store.TaskRound{{Round: 1}}}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.SubmitAssessed(ctx, "u:1", "wf_1:R2", "agent:a", "done", nil, "", "", nil, nil,
		&Assessment{Choice: "design", Reason: "试图覆盖"}); !errors.Is(err, ErrBadBody) {
		t.Fatalf("inherited route overridden: %v", err)
	}
	if _, err := f.svc.SubmitAssessed(ctx, "u:1", "wf_1:R2", "agent:a", "done", nil, "", "", nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	r2, _ := f.st.LoadTask("wf_1:R2")
	if r2.Route != "direct" || r2.SuggestedRoute != "direct" || r2.RouteReason != "无需设计" {
		t.Fatalf("inherited route wrong: %+v", r2)
	}
	if i, _ := f.st.LoadTask("wf_1:I"); i.State != store.TaskReady {
		t.Fatalf("inherited route did not follow source: %s", i.State)
	}
}

func TestRouteReworkClearsRouteAndReassessment(t *testing.T) {
	ctx := context.Background()
	f := routedServiceFixture(t, &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}}, []spec.Transition{
		{ID: "t_design", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "design", Activate: "D"},
		{ID: "t_direct", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "direct", Activate: "I", Skip: []string{"D"}},
		{ID: "back", On: spec.EventPattern{Type: "task.completed", Node: "R", Outcome: "revise"}, Activate: "T1"},
		{ID: "t_i", On: spec.EventPattern{Type: "task.completed", Node: "I", Outcome: "done"}, Activate: spec.End},
	})
	// Complete T1 with direct; then a review sends it back.
	if _, err := f.svc.SubmitAssessed(ctx, "u:1", "wf_1:T1", "agent:a", "done", nil, "", "", nil, nil,
		&Assessment{Choice: "direct", Reason: "不用设计"}); err != nil {
		t.Fatal(err)
	}
	if err := f.st.CreateTask(&store.Task{ID: "wf_1:R", WorkflowID: "wf_1", OrgID: "u:1", BUID: "bu", Key: "R", State: store.TaskReady, Assignee: "u:1", Rounds: []store.TaskRound{{Round: 1}}}); err != nil {
		t.Fatal(err)
	}
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{
			ID: "flow",
			Tasks: []spec.Task{
				{ID: "T1", Grant: "role:worker", Preset: "execute", Route: &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}}},
				{ID: "R", Grant: "role:reviewer", Preset: "review"},
				{ID: "D", Grant: "role:worker", Preset: "execute", Join: &spec.Join{Strategy: "any"}},
				{ID: "I", Grant: "role:worker", Preset: "execute", Join: &spec.Join{Strategy: "any"}},
			},
			Transitions: []spec.Transition{
				{ID: "t_design", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "design", Activate: "D"},
				{ID: "t_direct", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "direct", Activate: "I"},
				{ID: "back", On: spec.EventPattern{Type: "task.completed", Node: "R", Outcome: "revise"}, Activate: "T1"},
				{ID: "t_i", On: spec.EventPattern{Type: "task.completed", Node: "I", Outcome: "done"}, Activate: spec.End},
			},
		}, nil
	}
	if _, err := f.svc.SubmitTask(ctx, "u:1", "wf_1:R", "u:1", "revise", nil, "先补设计", ""); err != nil {
		t.Fatal(err)
	}
	reopened, _ := f.st.LoadTask("wf_1:T1")
	if reopened.State != store.TaskReady || reopened.Route != "" || reopened.SuggestedRoute != "" || reopened.RouteReason != "" {
		t.Fatalf("rework kept stale route: %+v", reopened)
	}
}

func TestRouteRejectsAssessmentWhenOutcomeHasNone(t *testing.T) {
	f := routedServiceFixture(t, &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}}, routeTransitions())
	// A review rejected outcome has no route: an assessment there is a bad body.
	f.svc.seams.Spec = func(context.Context, *store.Workflow) (spec.Workflow, error) {
		return spec.Workflow{
			ID:          "flow",
			Tasks:       []spec.Task{{ID: "T1", Grant: "role:worker", Preset: "review"}},
			Transitions: []spec.Transition{{ID: "t_rej", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "rejected"}, Activate: spec.End}},
		}, nil
	}
	if err := f.st.UpdateTask("wf_1:T1", store.TaskInProgress, 1, func(cur *store.Task) {
		cur.Assignee = "u:1"
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.SubmitAssessed(context.Background(), "u:1", "wf_1:T1", "u:1", "rejected", nil, "", "", nil, nil,
		&Assessment{Choice: "direct", Reason: "不该有"}); !errors.Is(err, ErrBadBody) {
		t.Fatalf("assessment on non-routed outcome: %v", err)
	}
}

func TestResolveAssessmentMissingEdge(t *testing.T) {
	f := newAckFixture(t)
	graph := spec.Workflow{
		Tasks:       []spec.Task{{ID: "T1", Route: &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}}}},
		Transitions: []spec.Transition{{ID: "a", On: spec.EventPattern{Type: "task.completed", Node: "T1", Outcome: "done"}, Route: "design", Activate: "D"}},
	}
	if _, err := f.svc.resolveAssessment(&store.Workflow{ID: "wf_1"}, graph, "T1", "done", &Assessment{Choice: "direct", Reason: "r"}); !errors.Is(err, ErrBadBody) {
		t.Fatalf("missing route edge accepted: %v", err)
	}
	if _, err := f.svc.resolveAssessment(&store.Workflow{ID: "wf_1"}, graph, "T1", "done", nil); !errors.Is(err, ErrBadBody) {
		t.Fatalf("missing assessment accepted: %v", err)
	}
}
