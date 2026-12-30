package service

import (
	"fmt"
	"slices"
	"sort"
	"strings"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/spec"
	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
)

// A library version and a BU revision are independent. Only a new BU
// delivery changes the review target; publishing a later draft does not.
func reviewWorks(wf *store.Workflow, t *store.Task, def *spec.Task, revs []AssetRevision) []store.ReviewWork {
	var works []store.ReviewWork
	for _, ref := range def.Reads {
		loc := wf.AssetBindings[ref.Asset].Read
		rev := 0
		pin := t.ReadsPinned[ref.Asset]
		for _, r := range revs {
			if r.Asset != ref.Asset || r.Revision <= rev || (pin > 0 && r.Revision != pin) {
				continue
			}
			loc, rev = r.Locator, r.Revision
		}
		if loc == nil || loc.Type != "artifact" {
			continue
		}
		work := store.ReviewWork{Asset: ref.Asset, Revision: rev}
		if a := loc.Artifact; a != nil {
			work.Space = a.Space
			work.ID = a.ID
			work.Seq = a.Seq
		}
		if pin > 0 && rev != pin {
			work.Seq = 0
		}
		works = append(works, work)
	}
	sort.Slice(works, func(i, j int) bool { return works[i].Asset < works[j].Asset })
	return works
}

func validateReview(current []store.ReviewWork, expected *store.ReviewSnapshot, round int, outcome string) error {
	if expected == nil {
		if len(current) > 0 && outcome == store.OutcomeApproved {
			return fmt.Errorf("%w: approved review needs a pinned artifact version", ErrBadBody)
		}
		return nil
	}
	if expected.TaskID == "" || expected.Round != round || !slices.Equal(current, expected.Works) {
		return fmt.Errorf("%w: review round or artifact changed", ErrConflict)
	}
	for _, work := range current {
		if outcome == store.OutcomeApproved && (work.Seq <= 0 || strings.TrimSpace(work.Space) == "" || strings.TrimSpace(work.ID) == "") {
			return fmt.Errorf("%w: a review needs an exact artifact version", ErrBadBody)
		}
	}
	return nil
}
