package simulator

import (
	"math"
	"testing"
)

func TestNusseltNumber(t *testing.T) {
	for _, face := range []faceOrientation{verticalFace, upwardFace, downwardFace} {
		if got := nusseltNumber(face, 0, 0.71, true); got != 1 {
			t.Errorf("face %d at zero Ra: got %g, want 1", face, got)
		}
	}
	for _, tc := range []struct {
		face     faceOrientation
		hot      bool
		ra, want float64
	}{
		{upwardFace, true, 16, 1.08},
		{downwardFace, true, 16, 1},
		{upwardFace, false, 256, 1.08},
		{downwardFace, false, 256, 2.16},
		{upwardFace, true, 1707, 0.54 * math.Pow(1707, 0.25)},
		{upwardFace, true, 1708, 0.54 * math.Pow(1708, 0.25)},
		{upwardFace, true, 1e8, 0.15 * math.Cbrt(1e8)},
	} {
		got := nusseltNumber(tc.face, tc.ra, 0.71, tc.hot)
		if math.Abs(got-tc.want) > 1e-12 {
			t.Errorf("face %d, hot=%t, Ra=%g: got %g, want %g", tc.face, tc.hot, tc.ra, got, tc.want)
		}
	}
	if got := nusseltNumber(verticalFace, 100, 0.71, true); !(got > 1) {
		t.Errorf("vertical face at Ra=100: got %g, want Nu > 1", got)
	}
}
