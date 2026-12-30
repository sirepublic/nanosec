package service

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
)

// Assessment is part of the completing round. A shadow records the advice but
// uses the definition's existing path. An inherited choice is read-only.
type Assessment struct {
	Choice string `json:"choice"`
	Reason string `json:"reason"`
}

type routeDecision struct{ actual, suggested, reason string }

// resolveAssessment decides which edge a completed task takes. The route is
// declared by the definition, so the submitter only supplies one of the finite
// choices; the service refuses a missing, unknown or ambiguous answer rather
// than silently falling through.
func (s *Service) resolveAssessment(wf *store.Workflow, graph spec.Workflow, key, outcome string, in *Assessment) (routeDecision, error) {
	var result routeDecision
	r := graph.RouteFor(key, outcome)
	if r == nil {
		if in != nil {
			return result, fmt.Errorf("%w: no assessment on this outcome", ErrBadBody)
		}
		return result, nil
	}
	if r.From != "" {
		if in != nil {
			return result, fmt.Errorf("%w: cannot override an inherited route", ErrBadBody)
		}
		src, ok := s.Store.LoadTask(wf.ID + ":" + r.From)
		if !ok || src.WorkflowID != wf.ID || src.State != store.TaskCompleted || graph.RouteFor(src.Key, src.Outcome) == nil || !slices.Contains(r.Choices, src.Route) {
			return result, fmt.Errorf("%w: missing source assessment", ErrConflict)
		}
		result = routeDecision{src.Route, src.SuggestedRoute, src.RouteReason}
	} else {
		if in == nil || !slices.Contains(r.Choices, in.Choice) || strings.TrimSpace(in.Reason) == "" {
			return result, fmt.Errorf("%w: assessment needs choice %v and reason", ErrBadBody, r.Choices)
		}
		result = routeDecision{in.Choice, in.Choice, strings.TrimSpace(in.Reason)}
		// Shadow mode records the advice but keeps the existing path.
		if r.Shadow != "" {
			result.actual = r.Shadow
		}
	}
	matches := 0
	for _, edge := range graph.Transitions {
		if edge.On.Node == key && edge.On.Type == "task.completed" && edge.On.Outcome == outcome && edge.Route == result.actual {
			matches++
		}
	}
	if matches != 1 {
		return result, fmt.Errorf("%w: ambiguous or missing route", ErrBadBody)
	}
	return result, nil
}

// replayRoute checks that an idempotent resubmit carries the same assessment
// that produced the stored route. A different choice is a new decision and must
// not be treated as a replay.
func (s *Service) replayRoute(wf *store.Workflow, graph spec.Workflow, t *store.Task, outcome string, in *Assessment) error {
	r := graph.RouteFor(t.Key, outcome)
	if r == nil {
		if in != nil || t.Route != "" {
			return ErrConflict
		}
		return nil
	}
	if r.From != "" {
		if in != nil {
			return ErrConflict
		}
		src, ok := s.Store.LoadTask(wf.ID + ":" + r.From)
		if !ok || src.State != store.TaskCompleted || t.Route != src.Route || t.SuggestedRoute != src.SuggestedRoute || t.RouteReason != src.RouteReason {
			return ErrConflict
		}
		return nil
	}
	if in == nil || !slices.Contains(r.Choices, in.Choice) || strings.TrimSpace(in.Reason) == "" {
		return ErrConflict
	}
	actual := in.Choice
	if r.Shadow != "" {
		actual = r.Shadow
	}
	if t.Route != actual || t.SuggestedRoute != in.Choice || t.RouteReason != strings.TrimSpace(in.Reason) {
		return ErrConflict
	}
	return nil
}

// skipRoute marks the branches the chosen edge did not take. They keep a
// visible reason instead of waiting for assets nobody will produce.
func (s *Service) skipRoute(ctx context.Context, wf *store.Workflow, graph spec.Workflow, ev store.Event) error {
	if ev.Route == "" {
		return nil
	}
	for _, edge := range graph.Transitions {
		if edge.On.Type != ev.Type || edge.On.Node != ev.Node || edge.On.Outcome != ev.Outcome || edge.Route != ev.Route {
			continue
		}
		for _, key := range edge.Skip {
			t, ok := s.Store.LoadTask(wf.ID + ":" + key)
			if !ok {
				return ErrNotFound
			}
			if t.State == store.TaskSkipped || t.State == store.TaskCompleted {
				continue
			}
			if t.State != store.TaskPending {
				return ErrConflict
			}
			reason := ev.Node + " → " + ev.Route + ": " + ev.RouteReason
			if err := s.Store.UpdateTask(t.ID, t.State, t.Seq, func(cur *store.Task) {
				cur.State = store.TaskSkipped
				cur.SkipReason = reason
				cur.UpdatedAt = s.Now()
			}); err != nil {
				return err
			}
			if _, err := s.emit(ctx, wf.OrgID, wf, "task.skipped", key, "", edge.ID, "engine"); err != nil {
				return err
			}
		}
	}
	return nil
}
