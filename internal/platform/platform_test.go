package platform

import "testing"

func TestVersionComparison(t *testing.T) {
	for _, tc := range []struct {
		a, b string
		want int
	}{{"15", "15.0", 0}, {"15.10", "15.2", 1}, {"14.9", "15", -1}, {"15.0.1", "15", 1}} {
		n, e := Compare(tc.a, tc.b)
		if e != nil || n != tc.want {
			t.Fatalf("%s %s: %d %v", tc.a, tc.b, n, e)
		}
	}
	for _, bad := range []string{"", "15.x", "15..1", "-1", "15.0.0.1"} {
		if _, e := Compare(bad, "15"); e == nil {
			t.Fatal("accepted", bad)
		}
	}
}
