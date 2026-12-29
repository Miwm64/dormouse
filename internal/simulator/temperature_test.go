package simulator

import (
	"math"
	"testing"
)

func TestColdProperties(t *testing.T) {
	for id := range solidDiffusivity {
		for _, temp := range []float64{173.15, 193.15, 253.15, 263.15, 273.15} {
			a, aok := diffusivityAt(id, temp)
			k, kok := conductivityAt(id, temp)
			if !aok || !kok || !(a > 0 && k > 0) {
				t.Fatalf("%s at %g K: a=%g, k=%g", id, temp, a, k)
			}
		}
		if coldConductivity[id][5] != solidConductivity[id][0] {
			t.Errorf("%s conductivity discontinuous at freezing", id)
		}
	}
	a, _ := diffusivityAt(MaterialCopper, 263.15)
	k, _ := conductivityAt(MaterialCopper, 263.15)
	if math.Abs(a-114.1e-6) > 1e-14 || math.Abs(k-389.7) > 1e-9 {
		t.Errorf("copper at -10 C: a=%g, k=%g", a, k)
	}
	dt, _ := conductionStepLimit(MaterialCopper, 0.01)
	if math.Abs(dt-0.01*0.01/(6*141.1e-6)) > 1e-12 {
		t.Errorf("unstable cold step limit %g", dt)
	}
}

func TestColdSimulation(t *testing.T) {
	for _, env := range []EnvironmentID{EnvironmentAir, EnvironmentVacuum} {
		for id := range solidDiffusivity {
			e := NewEngine()
			if err := e.Init(ShapeData{Grid: GridSpec{2, 1, 1, 0.01}, SolidMask: []uint8{1, 1}}); err != nil {
				t.Fatal(err)
			}
			celsius := -100.0
			cold := celsius + freezingPointKelvin
			params := PhysicsParams{MaterialID: id, EnvironmentID: env, InitialTemp: cold, AmbientTemp: cold}
			if err := e.SetPhysicsParams(params); err != nil {
				t.Fatal(err)
			}
			if f, err := e.SimulateNext(0.1); err != nil || f != nil {
				t.Fatalf("%s at -100 C: %v %v", id, f, err)
			}
			p := HeatPoint{Position: Point3D{0, .005, .005}, Radius: .01, TargetTemp: 263.15, Duration: 2}
			if _, err := e.AddHeatPoint(p); err != nil {
				t.Fatal(err)
			}
			if f, err := e.SimulateNext(1); err != nil || f != nil {
				t.Fatalf("%s: %v %v", id, f, err)
			}
			if got := e.temperatures[1]; !(cold < got && got < p.TargetTemp) {
				t.Fatalf("%s: unexpected neighbour temperature %g", id, got)
			}
		}
	}
}

func TestTemperatureBounds(t *testing.T) {
	e := NewEngine()
	if err := e.Init(ShapeData{Grid: GridSpec{1, 1, 1, .01}, SolidMask: []uint8{1}}); err != nil {
		t.Fatal(err)
	}
	params := PhysicsParams{MaterialID: MaterialCopper, EnvironmentID: EnvironmentAir, InitialTemp: 173.14, AmbientTemp: 273.15}
	if e.SetPhysicsParams(params) == nil {
		t.Fatal("accepted body below -100 C")
	}
	params.InitialTemp, params.AmbientTemp = 273.15, 173.14
	if e.SetPhysicsParams(params) == nil {
		t.Fatal("accepted air below -100 C")
	}
	if _, err := e.AddHeatPoint(HeatPoint{Radius: .01, Duration: 1, TargetTemp: 173.14}); err == nil {
		t.Fatal("accepted heat point below -100 C")
	}
}

// A hot environment can drive a solid past its limit after a successful step.
func TestDelayedDestruction(t *testing.T) {
	e := NewEngine()
	shape := ShapeData{Grid: GridSpec{1, 1, 1, .01}, SolidMask: []uint8{1}}
	if err := e.Init(shape); err != nil {
		t.Fatal(err)
	}
	params := PhysicsParams{
		MaterialID: MaterialWood, EnvironmentID: EnvironmentAir,
		InitialTemp: 293.15, AmbientTemp: 1073.15,
	}
	if err := e.SetPhysicsParams(params); err != nil {
		t.Fatal(err)
	}
	if event, err := e.SimulateNext(.1); err != nil || event != nil {
		t.Fatalf("unexpected failure at start: %v, %v", event, err)
	}
	event, err := e.SimulateNext(200)
	if err != nil {
		t.Fatal(err)
	}
	if event == nil || event.Kind != FailureDestroy || event.Time <= .1 || event.Time != e.GetTime() ||
		event.Temperature < failureTemp[MaterialWood] || e.GetState() != MaterialFailed {
		t.Fatalf("invalid destruction event: %+v", event)
	}
}
