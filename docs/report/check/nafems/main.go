// NAFEMS P16 9(i), steady-state temperature only.
// Run from module root: go run ./docs/report/check/nafems
// Reference: https://open-hydra.github.io/FUSS/vv/2D-steady-state-temperature-plate/
// Copper is a numerical surrogate: positive diffusivity cancels at equilibrium.
// Temperatures of boundary cells are prescribed at their centres.
package main

import (
	"fmt"
	"math"

	"github.com/Miwm64/dormouse/internal/simulator"
)

const (
	reference = 260.5 // degrees Celsius; used only after convergence
	maxSteps  = 10000
	tolerance = 1e-6 // absolute four-neighbour residual in K
)

func must(err error) {
	if err != nil {
		panic(err)
	}
}

func main() {
	fmt.Println("dx_mm  intervals  steps   T_A_C   abs_error_K  max_residual_K")
	for _, n := range []int{2, 4, 5, 8} {
		run(n)
	}
}

func run(n int) {
	// Three by two 0.2 m squares, each divided into n intervals per side.
	nx, ny := 3*n, 2*n
	h := 0.2 / float64(n)
	// Only the middle layer is physical. Outer layers mirror the interior.
	mask := make([]uint8, (nx+1)*(ny+1)*3)
	idx := func(i, j, k int) int { return i + (nx+1)*(j+(ny+1)*k) }
	for i := 0; i <= nx; i++ {
		for j := 0; j <= ny; j++ {
			mask[idx(i, j, 1)] = 1
			if i > 0 && i < nx && j > 0 && j < ny {
				mask[idx(i, j, 0)] = 1
				mask[idx(i, j, 2)] = 1
			}
		}
	}
	e := simulator.NewEngine()
	must(e.Init(simulator.ShapeData{
		Grid:      simulator.GridSpec{LengthX: nx + 1, LengthY: ny + 1, LengthZ: 3, CellSize: h},
		SolidMask: mask,
	}))
	const cold = 273.15
	// Keep each mirrored boundary update within one solver step. The copper
	// table now reaches its maximum diffusivity at -100 °C.
	const maxDiffusivity = 141.1e-6
	dt := 0.15 * h * h / maxDiffusivity
	must(e.SetPhysicsParams(simulator.PhysicsParams{
		MaterialID: simulator.MaterialCopper, EnvironmentID: simulator.EnvironmentVacuum,
		InitialTemp: cold, AmbientTemp: cold,
	}))
	add := func(x, y, z, t float64) int {
		id, err := e.AddHeatPoint(simulator.HeatPoint{
			Position: simulator.Point3D{X: x * h, Y: y * h, Z: z * h},
			Radius:   h, TargetTemp: t, Duration: (maxSteps + 1) * dt,
		})
		must(err)
		return id
	}
	for j := 0; j <= ny; j++ {
		add(0, float64(j)+.5, 1.5, cold+1000)
		add(float64(nx)+1, float64(j)+.5, 1.5, cold)
	}
	for i := 1; i < nx; i++ {
		add(float64(i)+.5, 0, 1.5, cold)
		add(float64(i)+.5, float64(ny)+1, 1.5, cold)
	}
	at := func(i, j int) float64 {
		v, ok := e.GetPoint(simulator.Point3D{X: (float64(i) + .5) * h, Y: (float64(j) + .5) * h, Z: 1.5 * h})
		if !ok {
			panic("bad point")
		}
		return v
	}
	ids := make([]int, 0, 2*(nx-1)*(ny-1))
	for step := 1; step <= maxSteps; step++ {
		// Each source is half a cell from its target and more than a cell from all other centres.
		// Matching temperatures on both sides cancel the two transverse fluxes.
		ids = ids[:0]
		for i := 1; i < nx; i++ {
			for j := 1; j < ny; j++ {
				x, y := float64(i)+.5, float64(j)+.5
				t := math.Max(cold, at(i, j))
				ids = append(ids, add(x, y, 0, t), add(x, y, 3, t))
			}
		}
		f, err := e.SimulateNext(dt)
		must(err)
		if f != nil {
			panic(f)
		}
		for _, id := range ids {
			must(e.RemoveHeatPoint(id))
		}
		if step%10 == 0 {
			r := 0.
			for i := 1; i < nx; i++ {
				for j := 1; j < ny; j++ {
					r = math.Max(r, math.Abs(at(i-1, j)+at(i+1, j)+at(i, j+1)+at(i, j-1)-4*at(i, j)))
				}
			}
			if r < tolerance {
				t := at(n, n) - cold
				fmt.Printf("%5.0f %5dx%-4d %5d %10.6f %11.6f %13.3g\n", 1000*h, nx, ny, step, t, math.Abs(t-reference), r)
				return
			}
		}
	}
	panic("stationary tolerance not reached")
}
