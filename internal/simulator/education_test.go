package simulator

import (
	"math"
	"testing"
)

func TestEducationReport(t *testing.T) {
	e := NewEngine()
	if _, err := e.GetEducationReport(nil); err == nil {
		t.Fatal("uninitialized report")
	}
	if err := e.Init(ShapeData{Grid: GridSpec{3, 1, 1, 0.01}, SolidMask: []uint8{1, 1, 0}}); err != nil {
		t.Fatal(err)
	}
	params := PhysicsParams{MaterialID: MaterialCopper, EnvironmentID: EnvironmentAir, InitialTemp: 293.15, AmbientTemp: 263.15}
	if err := e.SetPhysicsParams(params); err != nil {
		t.Fatal(err)
	}
	report := func(p *Point3D) EducationReport {
		t.Helper()
		r, err := e.GetEducationReport(p)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	if r := report(nil); r.SolidCells != 2 || r.MeanTemp != params.InitialTemp || r.Cell != nil {
		t.Fatalf("bad summary: %+v", r)
	}
	if report(&Point3D{X: .03}).Cell != nil {
		t.Fatal("air-only point selected a cell")
	}
	p := HeatPoint{Position: Point3D{0, .005, .005}, Radius: .01, TargetTemp: 373.15, Duration: 2}
	if _, err := e.AddHeatPoint(p); err != nil {
		t.Fatal(err)
	}
	// Multiple internal steps must contribute to one interval.
	if f, err := e.SimulateNext(0.5); err != nil || f != nil {
		t.Fatalf("step: %v %v", f, err)
	}
	src := report(&p.Position).Cell
	if src == nil || src.Change != (TemperatureChange{Source: 80}) {
		t.Fatalf("source: %+v", src)
	}
	probe := Point3D{.015, .005, .005}
	r := report(&probe)
	c := r.Cell
	if c == nil || r.Time != .5 || r.IntervalStart != 0 || r.MinTemp != c.Temperature || r.MaxTemp != p.TargetTemp || r.MeanTemp != (c.Temperature+p.TargetTemp)/2 {
		t.Fatalf("bad statistics: %+v", r)
	}
	if c.ExposedFaces != 5 || c.Conductivity <= 0 || c.Diffusivity <= 0 || c.Rayleigh == nil || c.Nusselt == nil || *c.Nusselt < 1 || c.HConvection <= 0 || c.HRadiation <= 0 {
		t.Fatalf("bad coefficients: %+v", c)
	}
	d := c.Change
	if d.Conduction <= 0 || d.Convection >= 0 || d.Radiation >= 0 || d.Source != 0 || math.Abs(c.Temperature-params.InitialTemp-d.Conduction-d.Convection-d.Radiation) > 1e-10 {
		t.Fatalf("unbalanced interval: %+v", c)
	}
	if _, err := e.SimulateNext(.1); err != nil {
		t.Fatal(err)
	}
	if r := report(&p.Position); r.IntervalStart != .5 || r.Cell.Change != (TemperatureChange{}) {
		t.Fatalf("stale interval: %+v", r)
	}
	if err := e.Reset(); err != nil {
		t.Fatal(err)
	}
	if r := report(&probe); r.Time != 0 || r.IntervalStart != 0 || r.Cell.Change != (TemperatureChange{}) {
		t.Fatal("stale reset data")
	}
	params.EnvironmentID = EnvironmentVacuum
	if err := e.SetPhysicsParams(params); err != nil {
		t.Fatal(err)
	}
	if c := report(&probe).Cell; c.Rayleigh != nil || c.Nusselt != nil || c.HConvection != 0 || c.HRadiation <= 0 {
		t.Fatalf("vacuum: %+v", c)
	}
}
