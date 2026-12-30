package engine

import (
	"testing"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
)

func routedWorkflow(shadow string) spec.Workflow {
	return spec.Workflow{
		ID: "r", Name: "r", Description: "r",
		Tasks: []spec.Task{
			{ID: "R", Grant: "role:r", Route: &spec.Route{Outcome: "done", Choices: []string{"design", "direct"}, Shadow: shadow}},
			{ID: "D", Grant: "role:r"},
			{ID: "I", Grant: "role:r"},
		},
		Transitions: []spec.Transition{
			{ID: "start", On: spec.EventPattern{Type: "workflow.started"}, Activate: "R"},
			{ID: "t_design", On: spec.EventPattern{Type: "task.completed", Node: "R", Outcome: "done"}, Route: "design", Activate: "D", Skip: []string{"I"}},
			{ID: "t_direct", On: spec.EventPattern{Type: "task.completed", Node: "R", Outcome: "done"}, Route: "direct", Activate: "I", Skip: []string{"D"}},
			{ID: "end_d", On: spec.EventPattern{Type: "task.completed", Node: "D", Outcome: "done"}, Activate: spec.End},
			{ID: "end_i", On: spec.EventPattern{Type: "task.completed", Node: "I", Outcome: "done"}, Activate: spec.End},
		},
	}
}

func TestAdvance_RouteFiltersEdges(t *testing.T) {
	wf := routedWorkflow("")
	views := map[string]TaskView{
		"R": {State: store.TaskInProgress},
		"D": {State: store.TaskPending},
		"I": {State: store.TaskPending},
	}
	ev := store.Event{Type: "task.completed", Node: "R", Outcome: "done", Route: "direct"}
	steps := Advance(wf, views, ev)
	if len(steps) != 1 || steps[0].Transition != "t_direct" || !steps[0].Activate || steps[0].Target != "I" {
		t.Fatalf("wrong routed steps: %+v", steps)
	}
	if steps := Advance(wf, views, store.Event{Type: "task.completed", Node: "R", Outcome: "done"}); len(steps) != 0 {
		t.Fatalf("missing route matched an edge: %+v", steps)
	}
}

func TestAdvance_SkippedTaskStaysSkipped(t *testing.T) {
	wf := routedWorkflow("")
	views := map[string]TaskView{
		"R": {State: store.TaskInProgress},
		"D": {State: store.TaskSkipped},
		"I": {State: store.TaskPending},
	}
	steps := Advance(wf, views, store.Event{Type: "task.completed", Node: "R", Outcome: "done", Route: "direct"})
	if len(steps) != 1 || !steps[0].Activate {
		t.Fatalf("chosen branch blocked: %+v", steps)
	}
	steps = Advance(wf, views, store.Event{Type: "task.completed", Node: "I", Outcome: "done", Route: ""})
	if len(steps) != 1 || !steps[0].End {
		t.Fatalf("normal edge lost: %+v", steps)
	}
	// A skipped target never activates even if another edge points at it.
	wf.Transitions = append(wf.Transitions, spec.Transition{ID: "late", On: spec.EventPattern{Type: "task.completed", Node: "R", Outcome: "done"}, Activate: "D"})
	steps = Advance(wf, map[string]TaskView{"R": {State: store.TaskInProgress}, "D": {State: store.TaskSkipped}}, store.Event{Type: "task.completed", Node: "R", Outcome: "done"})
	if len(steps) != 1 || steps[0].Activate || steps[0].Reason != "skipped" {
		t.Fatalf("skipped task reactivated: %+v", steps)
	}
}

func TestReplay_SkippedFromLedger(t *testing.T) {
	wf := routedWorkflow("")
	states := Replay(wf, []store.Event{
		{Type: "task.ready", Node: "R"},
		{Type: "task.completed", Node: "R", Outcome: "done", Route: "direct"},
		{Type: "task.ready", Node: "I"},
		{Type: "task.skipped", Node: "D"},
	})
	if states["D"] != store.TaskSkipped || states["I"] != store.TaskReady || states["R"] != store.TaskCompleted {
		t.Fatalf("replay mismatch: %v", states)
	}
}

func TestLoop_RouteSkipsUnchosenBranch(t *testing.T) {
	wf := routedWorkflow("")
	loop := NewLoop(wf)
	loop.Routes = map[string]string{"R": "direct"}
	events, err := loop.Run("t")
	if err != nil {
		t.Fatal(err)
	}
	if !loop.Completed() {
		t.Fatalf("not completed: %+v", events)
	}
	snap := loop.Snapshot()
	if snap["D"] != store.TaskSkipped || snap["I"] != store.TaskCompleted || snap["R"] != store.TaskCompleted {
		t.Fatalf("wrong branch states: %v", snap)
	}
	skipped := false
	for _, ev := range events {
		if ev.Type == "task.skipped" && ev.Node == "D" {
			skipped = true
		}
		if ev.Type == "task.completed" && ev.Node == "R" && ev.Route != "direct" {
			t.Fatalf("route not on event: %+v", ev)
		}
	}
	if !skipped {
		t.Fatal("no task.skipped ledger row")
	}
}

func TestLoop_ShadowKeepsDefinitionPath(t *testing.T) {
	wf := routedWorkflow("design")
	loop := NewLoop(wf)
	loop.Routes = map[string]string{"R": "direct"}
	if _, err := loop.Run("t"); err != nil {
		t.Fatal(err)
	}
	snap := loop.Snapshot()
	if snap["D"] != store.TaskCompleted || snap["I"] != store.TaskSkipped {
		t.Fatalf("shadow changed the path: %v", snap)
	}
}

func TestLoop_RouteMissingFails(t *testing.T) {
	loop := NewLoop(routedWorkflow(""))
	if _, err := loop.Run("t"); err == nil {
		t.Fatal("missing route accepted")
	}
}
