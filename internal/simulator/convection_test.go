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

// The same 20 x 15 x 10 cm body, with one layer of air around the mask.
func TestConvectionUsesBodyDimensions(t *testing.T) {
	const surface, ambient = 373.15, 293.15
	transfer := func(face faceOrientation, length float64) faceTransfer {
		t.Helper()
		h, err := faceHeatTransfer(EnvironmentAir, face, surface, ambient, length, .8)
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	const horizontal = .20 * .10 / (2 * (.20 + .10))
	side := transfer(verticalFace, .15)
	top := transfer(upwardFace, horizontal)
	bottom := transfer(downwardFace, horizontal)

	for _, n := range []int{2, 4, 8} {
		g := GridSpec{4*n + 2, 3*n + 2, 2*n + 2, .05 / float64(n)}
		mask := make([]byte, g.LengthX*g.LengthY*g.LengthZ)
		for z := 1; z <= 2*n; z++ {
			for y := 1; y <= 3*n; y++ {
				for x := 1; x <= 4*n; x++ {
					mask[x+g.LengthX*(y+g.LengthY*z)] = 1
				}
			}
		}
		e := NewEngine()
		if err := e.Init(ShapeData{Grid: g, SolidMask: mask}); err != nil {
			t.Fatal(err)
		}
		if err := e.SetPhysicsParams(PhysicsParams{MaterialAluminum, EnvironmentAir, surface, ambient}); err != nil {
			t.Fatal(err)
		}
		for _, tc := range []struct {
			x, y  int
			h, ra float64
		}{
			{1, n, side.convection, side.rayleigh},
			{n, 3 * n, top.convection, top.rayleigh},
			{n, 1, bottom.convection, bottom.rayleigh},
			{1, 3 * n, (side.convection + top.convection) / 2, (side.rayleigh + top.rayleigh) / 2},
		} {
			p := e.cellCenter(tc.x + g.LengthX*(tc.y+g.LengthY*n))
			r, err := e.GetEducationReport(&p)
			if err != nil {
				t.Fatal(err)
			}
			c := r.Cell
			if c == nil || c.Rayleigh == nil {
				t.Fatalf("missing surface data at %v", p)
			}
			if !(math.Abs(c.HConvection-tc.h) < 1e-10 && math.Abs(*c.Rayleigh/tc.ra-1) < 1e-10) {
				t.Errorf("dx=%g at %v: h=%g Ra=%g, want h=%g Ra=%g", g.CellSize, p, c.HConvection, *c.Rayleigh, tc.h, tc.ra)
			}
		}
	}
}
