package service

import (
	"context"
	"encoding/json"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"

	"github.com/kobeyoung81/nanosec/nanobusiness/internal/store"
)

// Concurrent starts that carry the same idempotency key must leave one
// workflow row and hand every caller that same instance. The unique partial
// index on (org_id, idempotency_key) decides the winner; the losers read the
// winner back through reusedStart. Self-skips unless a MongoDB URI is set,
// like the other store-backed tests.
func TestStart_ConcurrentSameIdempotencyKey_MakesOneInstance(t *testing.T) {
	uri := strings.TrimSpace(os.Getenv("NANOSEC_BUSINESS_MONGO_URI"))
	if uri == "" {
		t.Skip("set NANOSEC_BUSINESS_MONGO_URI to run the DB-backed idempotent start test")
	}
	dbName := store.DatabaseName(uri)
	if dbName == "" {
		dbName = "nanosec_test"
	}
	ctx := context.Background()
	mp, err := store.OpenMongo(ctx, uri, dbName)
	if err != nil {
		t.Fatalf("open mongo: %v", err)
	}
	t.Cleanup(func() { _ = mp.Close(ctx) })
	if _, err := mp.Migrate(ctx); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	id := strconv.FormatInt(time.Now().UnixNano(), 10)
	org := "u:idemtest-" + id
	bu := "bu-idem-" + id
	key := "idem-" + id
	db := mp.DB()
	t.Cleanup(func() {
		for _, coll := range []string{"bu_workflows", "bu_tasks", "bu_events"} {
			_, _ = db.Collection(coll).DeleteMany(ctx, bson.M{"org_id": org})
		}
		_, _ = db.Collection("bu_business_units").DeleteMany(ctx, bson.M{"org_id": org})
		_, _ = db.Collection("bu_versions").DeleteMany(ctx, bson.M{"org_id": org})
		_, _ = db.Collection("bu_workflow_versions").DeleteMany(ctx, bson.M{"org_id": org})
	})

	now := time.Now().UTC()
	unitSpec := `{"business_unit":{"id":"bu-idem","name":"Idem","version":"1.0.0","parameters":[],"roles":[{"id":"worker","kind":"agent","name":"Worker"}],"assets":[],"workflows":[]}}`
	if _, err := db.Collection("bu_business_units").InsertOne(ctx, bson.M{
		"_id": org + ":" + bu, "org_id": org, "id": bu, "name": "Idem",
		"state": store.StateActive, "current_version": 1, "spec_id": "bu-idem", "spec_number": 1,
		"created_at": now, "updated_at": now,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Collection("bu_versions").InsertOne(ctx, bson.M{
		"_id": "ver_" + id, "org_id": org, "bu_id": bu, "number": 1, "version": "1.0.0",
		"spec": json.RawMessage(unitSpec), "checksum": "sha256:x", "created_at": now,
	}); err != nil {
		t.Fatal(err)
	}
	wfSpec := `{"id":"flow","tasks":[{"id":"T1","grant":"role:worker","preset":"execute","reads":[],"writes":[]}],"transitions":[{"id":"t1","on":{"type":"workflow.started"},"activate":"T1"}]}`
	if _, err := db.Collection("bu_workflow_versions").InsertOne(ctx, bson.M{
		"_id": "wfv_" + id, "org_id": org, "bu_id": bu, "workflow_id": "flow", "number": 1,
		"spec": json.RawMessage(wfSpec), "checksum": "sha256:x", "created_at": now,
	}); err != nil {
		t.Fatal(err)
	}

	svc := (&Service{DB: db, Now: func() time.Time { return time.Now().UTC() }}).WithPort(mp)

	const racers = 8
	var wg sync.WaitGroup
	results := make([]*StartResult, racers)
	errs := make([]error, racers)
	start := make(chan struct{})
	for i := 0; i < racers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			res, err := svc.Start(ctx, org, bu, "flow", org, nil, nil, key)
			results[i], errs[i] = res, err
		}(i)
	}
	close(start)
	wg.Wait()

	ids := map[string]int{}
	reused := 0
	for i, r := range results {
		if errs[i] != nil {
			t.Fatalf("start %d: %v", i, errs[i])
		}
		ids[r.Workflow.ID]++
		if r.Reused {
			reused++
		}
		if len(r.Tasks) != 1 {
			t.Fatalf("start %d returned %d tasks, want 1", i, len(r.Tasks))
		}
	}
	if len(ids) != 1 {
		t.Fatalf("same idempotency key produced %d instances: %v", len(ids), ids)
	}
	if reused != racers-1 {
		t.Fatalf("reused = %d, want %d", reused, racers-1)
	}
	n, err := db.Collection("bu_workflows").CountDocuments(ctx, bson.M{"org_id": org, "idempotency_key": key})
	if err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("workflow rows with key = %d, want 1", n)
	}
}
