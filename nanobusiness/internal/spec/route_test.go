package spec

import "testing"

func routedDoc() Document {
	d := baseDoc()
	// One execute task routes on done between two branches that skip each other;
	// the second workflow stays as the clean baseline.
	d.BusinessUnit.Workflows = []Workflow{{
		ID: "W1", Name: "分流", Description: "分流",
		Tasks: []Task{
			{ID: "R", Preset: "execute", Grant: "role:r", Route: &Route{Outcome: "done", Choices: []string{"design", "direct"}}},
			{ID: "D", Preset: "execute", Grant: "role:r"},
			{ID: "I", Preset: "execute", Grant: "role:r"},
		},
		Transitions: []Transition{
			{ID: "start", On: EventPattern{Type: "workflow.started"}, Activate: "R"},
			{ID: "ra", On: EventPattern{Type: "task.completed", Node: "R", Outcome: "done"}, Route: "design", Activate: "D", Skip: []string{"I"}},
			{ID: "rb", On: EventPattern{Type: "task.completed", Node: "R", Outcome: "done"}, Route: "direct", Activate: "I", Skip: []string{"D"}},
			{ID: "enda", On: EventPattern{Type: "task.completed", Node: "D", Outcome: "done"}, Activate: End},
			{ID: "endb", On: EventPattern{Type: "task.completed", Node: "I", Outcome: "done"}, Activate: End},
		},
	}}
	return d
}

func w1Blocked(t *testing.T, d Document) bool {
	t.Helper()
	rep := validateDoc(t, d)
	for _, c := range rep.Checks {
		if c.ID == "W-1" {
			return !c.OK
		}
	}
	t.Fatal("no W-1 check")
	return false
}

func TestRouteDefinitionValid(t *testing.T) {
	if w1Blocked(t, routedDoc()) {
		t.Fatal("valid route definition blocked")
	}
}

func TestRouteDefinitionRejections(t *testing.T) {
	cases := map[string]func(*Document){
		"wrong outcome": func(d *Document) { d.BusinessUnit.Workflows[0].Tasks[0].Route.Outcome = "rejected" },
		"one choice": func(d *Document) {
			r := d.BusinessUnit.Workflows[0].Tasks[0].Route
			r.Choices = []string{"design"}
		},
		"shadow outside choices": func(d *Document) {
			d.BusinessUnit.Workflows[0].Tasks[0].Route.Shadow = "other"
		},
		"missing edge": func(d *Document) {
			w := &d.BusinessUnit.Workflows[0]
			w.Transitions = append(w.Transitions[:2], w.Transitions[3:]...)
		},
		"duplicate edge": func(d *Document) {
			w := &d.BusinessUnit.Workflows[0]
			w.Transitions = append(w.Transitions, Transition{ID: "dup", On: EventPattern{Type: "task.completed", Node: "R", Outcome: "done"}, Route: "design", Activate: "D"})
		},
		"unconditional edge": func(d *Document) {
			d.BusinessUnit.Workflows[0].Transitions[1].Route = ""
		},
		"bad skip": func(d *Document) {
			d.BusinessUnit.Workflows[0].Transitions[1].Skip = []string{"missing"}
		},
		"skip target or self": func(d *Document) {
			d.BusinessUnit.Workflows[0].Transitions[1].Skip = []string{"D"}
		},
		"route with condition": func(d *Document) {
			d.BusinessUnit.Workflows[0].Transitions[1].When = []string{"fact"}
		},
		"route edge to end": func(d *Document) {
			d.BusinessUnit.Workflows[0].Transitions[1].Activate = End
		},
		"invalid from": func(d *Document) {
			r2 := d.BusinessUnit.Workflows[0].Tasks[0]
			r2.ID = "R2"
			r2.Route = &Route{Outcome: "done", Choices: []string{"design", "direct"}, From: "missing"}
			d.BusinessUnit.Workflows[0].Tasks = append(d.BusinessUnit.Workflows[0].Tasks, r2)
		},
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			d := routedDoc()
			mutate(&d)
			if !w1Blocked(t, d) {
				t.Fatalf("%s was accepted", name)
			}
		})
	}
}

func TestRouteInheritedDefinition(t *testing.T) {
	d := routedDoc()
	w := &d.BusinessUnit.Workflows[0]
	w.Tasks = append(w.Tasks, Task{ID: "R2", Preset: "execute", Grant: "role:r",
		Route: &Route{Outcome: "done", Choices: []string{"design", "direct"}, From: "R"}})
	w.Transitions = append(w.Transitions,
		Transition{ID: "r2a", On: EventPattern{Type: "task.completed", Node: "R2", Outcome: "done"}, Route: "design", Activate: "D"},
		Transition{ID: "r2b", On: EventPattern{Type: "task.completed", Node: "R2", Outcome: "done"}, Route: "direct", Activate: "I"},
	)
	w.Tasks[1].Join = &Join{Strategy: "any"}
	w.Tasks[2].Join = &Join{Strategy: "any"}
	if w1Blocked(t, d) {
		t.Fatal("valid inherited route blocked")
	}
	// An inherited route cannot also ask for a choice.
	w.Tasks[3].Route.Shadow = "design"
	if !w1Blocked(t, d) {
		t.Fatal("inherited route with shadow accepted")
	}
}
