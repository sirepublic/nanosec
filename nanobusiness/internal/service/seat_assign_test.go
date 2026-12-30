package service

import (
	"context"
	"testing"
	"time"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/engine"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
)

// A seat marked agent in the definition may still be bound to a person, and a
// unit whose agent seat has no agent bound is worked by its person. The start
// path already respected that; a task activated by a transition must land on the
// same person instead of sitting ready with no assignee.
func TestApplyStep_AgentSeatBoundToPersonGetsThePerson(t *testing.T) {
	now := time.Date(2026, 12, 8, 6, 0, 0, 0, time.UTC)
	port := store.NewMemPort()
	st := store.New(port)
	st.WithClock(func() time.Time { return now })
	wf := &store.Workflow{
		ID: "wf_1", OrgID: "u:1", BUID: "bu", WorkflowID: "flow",
		State: "running", StartedAt: now,
	}
	if err := st.CreateWorkflow(wf); err != nil {
		t.Fatal(err)
	}
	task := &store.Task{
		ID: "wf_1:T1", WorkflowID: "wf_1", OrgID: "u:1", BUID: "bu", Key: "T1",
		State: store.TaskPending, UpdatedAt: now,
		Rounds: []store.TaskRound{{Round: 1, StartedAt: now}},
	}
	if err := st.CreateTask(task); err != nil {
		t.Fatal(err)
	}
	svc := (&Service{Now: func() time.Time { return now }}).WithPort(port)
	svc.seams = &seams{
		Spec: func(context.Context, *store.Workflow) (spec.Workflow, error) {
			return spec.Workflow{ID: "flow", Tasks: []spec.Task{
				{ID: "T1", Grant: "role:worker", Preset: "execute"},
			}}, nil
		},
		Roles: func(context.Context, string, string) (map[string]string, error) {
			return map[string]string{"worker": "agent"}, nil
		},
		Agents: func(context.Context, string, string, string) ([]string, error) { return nil, nil },
		Human:  func(context.Context, string, string, string) string { return "u:1" },
	}

	step := engine.Step{Transition: "t1", Activate: true, Target: "T1"}
	if err := svc.applyStep(context.Background(), "u:1", wf, step,
		store.Event{Type: "task.completed", Actor: "u:1"}); err != nil {
		t.Fatalf("applyStep: %v", err)
	}
	got, ok := st.LoadTask("wf_1:T1")
	if !ok {
		t.Fatal("task disappeared")
	}
	if got.State != store.TaskReady {
		t.Fatalf("state = %q, want ready", got.State)
	}
	if got.Assignee != "u:1" {
		t.Fatalf("assignee = %q, want u:1", got.Assignee)
	}
}

// With an agent bound to the seat the dispatch path owns the task: the person
// must not take it away before the agent has been offered it.
func TestApplyStep_AgentSeatWithAgentIsLeftForDispatch(t *testing.T) {
	now := time.Date(2026, 12, 8, 6, 0, 0, 0, time.UTC)
	port := store.NewMemPort()
	st := store.New(port)
	st.WithClock(func() time.Time { return now })
	wf := &store.Workflow{
		ID: "wf_1", OrgID: "u:1", BUID: "bu", WorkflowID: "flow",
		State: "running", StartedAt: now,
	}
	if err := st.CreateWorkflow(wf); err != nil {
		t.Fatal(err)
	}
	task := &store.Task{
		ID: "wf_1:T1", WorkflowID: "wf_1", OrgID: "u:1", BUID: "bu", Key: "T1",
		State: store.TaskPending, UpdatedAt: now,
		Rounds: []store.TaskRound{{Round: 1, StartedAt: now}},
	}
	if err := st.CreateTask(task); err != nil {
		t.Fatal(err)
	}
	svc := (&Service{Now: func() time.Time { return now }}).WithPort(port)
	svc.Bus = &fakeBus{}
	svc.seams = &seams{
		Spec: func(context.Context, *store.Workflow) (spec.Workflow, error) {
			return spec.Workflow{ID: "flow", Tasks: []spec.Task{
				{ID: "T1", Grant: "role:worker", Preset: "execute"},
			}}, nil
		},
		Roles: func(context.Context, string, string) (map[string]string, error) {
			return map[string]string{"worker": "agent"}, nil
		},
		Agents: func(context.Context, string, string, string) ([]string, error) {
			return []string{"a"}, nil
		},
		Human: func(context.Context, string, string, string) string { return "u:1" },
	}

	step := engine.Step{Transition: "t1", Activate: true, Target: "T1"}
	if err := svc.applyStep(context.Background(), "u:1", wf, step,
		store.Event{Type: "task.completed", Actor: "u:1"}); err != nil {
		t.Fatalf("applyStep: %v", err)
	}
	got, _ := st.LoadTask("wf_1:T1")
	// Dispatch assigned the bound agent, not the person.
	if got.Assignee == "u:1" {
		t.Fatalf("person took a deliverable agent seat: %q", got.Assignee)
	}
}
