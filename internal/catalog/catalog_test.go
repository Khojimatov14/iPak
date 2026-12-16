package catalog

import (
	"strings"
	"testing"
)

func TestRejectUntrustedMetadata(t *testing.T) {
	cases := []string{
		`{"schema_version":2,"packages":[]}`,
		`{"schema_version":1,"packages":[],"unexpected":true}`,
		`{"schema_version":1,"packages":[]} {}`,
		`{"schema_version":1,"packages":[{"name":"../escape","version":"1","license":"MIT"}]}`,
		`{"schema_version":1,"packages":[{"name":"a","version":"1","license":"MIT","dependencies":["missing"]}]}`,
	}
	for _, input := range cases {
		if _, err := Decode(strings.NewReader(input)); err == nil {
			t.Errorf("accepted invalid catalog: %s", input)
		}
	}
}
func TestSearch(t *testing.T) {
	c, err := Decode(strings.NewReader(`{"schema_version":1,"packages":[{"name":"jq","version":"1","summary":"JSON processor","license":"MIT","dependencies":[],"artifacts":[]}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := c.Search("json"); len(got) != 1 || got[0].Name != "jq" {
		t.Fatal(got)
	}
}
