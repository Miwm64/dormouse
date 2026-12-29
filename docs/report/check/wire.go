// Run from the repository root: go run ./docs/report/check
package main

import (
	"fmt"
	"math"

	sim "github.com/Miwm64/dormouse/internal/simulator"
)

const (
	n       = 40
	dx      = 0.001
	dt      = 0.001
	ambient = 293.15
	hot     = 373.15
	k       = 388.1 + (379.5-388.1)*0.6 // copper at 60 C
	a       = 111e-6
	length  = (n - 0.5) * dx // origin at the centre of the first cell
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}

func main() {
	e := sim.NewEngine()
	mask := make([]uint8, n)
	for i := range mask {
		mask[i] = 1
	}
	check(e.Init(sim.ShapeData{Grid: sim.GridSpec{LengthX: n, LengthY: 1, LengthZ: 1, CellSize: dx}, SolidMask: mask}))
	check(e.SetPhysicsParams(sim.PhysicsParams{MaterialID: sim.MaterialCopper, EnvironmentID: sim.EnvironmentAir, InitialTemp: ambient, AmbientTemp: ambient}))
	_, err := e.AddHeatPoint(sim.HeatPoint{Position: sim.Point3D{X: 0, Y: dx / 2, Z: dx / 2}, Radius: dx, Duration: 121, TargetTemp: hot})
	check(err)
	// Separate control with constant properties. Freeze the surface at 60 C and air film at 40 C.
	const surface = 333.15
	const airK = 0.0243 + 0.4*(0.0314-0.0243)
	const h = airK/dx + 0.8*5.67e-8*(surface+ambient)*(surface*surface+ambient*ambient)
	m := math.Sqrt(4 * h / (k * dx))
	F := func(z float64) float64 { return math.Cosh(m*z) + h/(k*m)*math.Sinh(m*z) }
	fmt.Println("h, k, m:", h, k, m)
	var u, old, prev [n]float64
	for i := range u {
		u[i] = 20
		prev[i] = 20
	}
	u[0] = 100
	steps := 0
	fmt.Println("time, engine at x=20, control at x=20, maximum engine change since previous sample")
	for _, sec := range []int{2, 5, 10, 20, 40, 100, 120} {
		failure, err := e.SimulateNext(float64(sec) - e.GetTime())
		check(err)
		if failure != nil {
			panic(failure)
		}
		for ; steps < sec*1000; steps++ {
			old = u
			for i := 1; i < n; i++ {
				d, faces := old[i-1]-old[i], 4.
				if i+1 < n {
					d += old[i+1] - old[i]
				} else {
					faces = 5
				}
				u[i] += a * dt / (dx * dx) * (d + faces*h*dx/k*(20-old[i]))
			}
		}
		grid, err := e.GetGridView()
		check(err)
		change := 0.
		for i, t := range grid.Data {
			c := float64(t) - 273.15
			change = math.Max(change, math.Abs(c-prev[i]))
			prev[i] = c
		}
		fmt.Println(sec, prev[20], u[20], change)
		if sec == 120 && !(change < 0.001) {
			panic("wire did not reach steady state")
		}
	}
	fmt.Println("x_mm, analytic, control, engine")
	var maxControl, maxEngine float64
	for i, c := range prev {
		exact := 20 + 80*F(length-float64(i)*dx)/F(length)
		maxControl = math.Max(maxControl, math.Abs(u[i]-exact))
		maxEngine = math.Max(maxEngine, math.Abs(c-exact))
		fmt.Printf("%d %.8f %.8f %.8f\n", i, exact, u[i], c)
	}
	fmt.Println("max errors", maxControl, maxEngine)
	if !(maxControl < 0.001) {
		panic("constant-coefficient solution disagrees with the analytical profile")
	}
	for _, i := range []int{20, 39} {
		p := sim.Point3D{X: (float64(i) + 0.5) * dx, Y: dx / 2, Z: dx / 2}
		report, err := e.GetEducationReport(&p)
		check(err)
		cell := report.Cell
		fmt.Printf("x=%d mm: Ra=%.5f mean_Nu=%.5f h_conv=%.5f h_rad=%.5f\n",
			i, *cell.Rayleigh, *cell.Nusselt, cell.HConvection, cell.HRadiation)
	}
}
