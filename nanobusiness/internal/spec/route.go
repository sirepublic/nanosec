package spec

import (
	"slices"
	"strings"
)

// Route is a finite choice for one successful outcome. From reuses a prior
// assessment without asking a human to classify the same request again.
type Route struct {
	Outcome string   `json:"outcome"`
	Choices []string `json:"choices"`
	Shadow  string   `json:"shadow,omitempty"`
	From    string   `json:"from,omitempty"`
}

func (w Workflow) RouteFor(node, outcome string) *Route {
	for _, t := range w.Tasks {
		if t.ID == node && t.Route != nil && t.Route.Outcome == outcome {
			return t.Route
		}
	}
	return nil
}

func checkRoutes(w Workflow) []problem {
	var out []problem
	bad := func(id, msg string) { out = append(out, problem{id, msg}) }
	tasks := map[string]Task{}
	inbound := map[string]int{}
	for _, t := range w.Tasks {
		tasks[t.ID] = t
	}
	for _, e := range w.Transitions {
		inbound[e.Activate]++
		if e.Route != "" || len(e.Skip) > 0 {
			r := w.RouteFor(e.On.Node, e.On.Outcome)
			if r == nil || e.On.Type != "task.completed" || !slices.Contains(r.Choices, e.Route) || e.Activate == End || len(e.When) > 0 {
				bad(e.ID, "分流边必须对应已声明的选项和非终点任务")
			}
			for _, id := range e.Skip {
				if _, ok := tasks[id]; !ok || id == e.Activate || id == e.On.Node {
					bad(e.ID, "跳过目标无效")
				}
			}
		}
	}
	for _, t := range w.Tasks {
		r := t.Route
		if r == nil {
			continue
		}
		if (r.Outcome != "approved" && r.Outcome != "done") || !possibleOutcomes(t.Preset)[r.Outcome] || len(r.Choices) < 2 {
			bad(t.ID, "分流必须指定成功结论和至少两条路径")
		}
		if r.Shadow != "" && !slices.Contains(r.Choices, r.Shadow) {
			bad(t.ID, "影子路径不存在")
		}
		if r.From != "" {
			src := tasks[r.From].Route
			if src == nil || src.From != "" || r.From == t.ID || r.Shadow != "" || !slices.Equal(src.Choices, r.Choices) {
				bad(t.ID, "继承的分流来源无效")
			}
		}
		counts := map[string]int{}
		for _, e := range w.Transitions {
			if e.On.Type != "task.completed" || (e.On.Node != "" && e.On.Node != t.ID) || (e.On.Outcome != "" && e.On.Outcome != r.Outcome) {
				continue
			}
			if e.Route == "" {
				bad(e.ID, "分流与无条件边冲突")
			}
			counts[e.Route]++
			if e.Activate != End {
				j := tasks[e.Activate].Join
				if inbound[e.Activate] > 1 && (j == nil || j.Strategy != "any") {
					bad(e.ID, "互斥分流的汇入点应使用 any")
				}
			}
		}
		for i, c := range r.Choices {
			if strings.TrimSpace(c) == "" || c != strings.TrimSpace(c) || slices.Contains(r.Choices[:i], c) || counts[c] != 1 {
				bad(t.ID, "每个分流值必须唯一对应一条边")
			}
		}
	}
	return out
}
