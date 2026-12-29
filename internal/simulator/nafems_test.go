package simulator

import (
	"math"
	"testing"
)

// Run with go test -v ./internal/simulator -run TestNAFEMS.
// Use the production heat-transfer functions with NAFEMS material data.
// The standard material presets and the UI are not part of these tests.
func TestNAFEMST2(t *testing.T) {
	// https://docs.software.vt.edu/abaqusv2025/English/SIMACAEBMKRefMap/simabmk-c-t2.htm
	const (
		length     = 0.1
		hot        = 1000.
		ambient    = 300.
		k          = 55.6
		a          = k / (7850 * 460)
		emissivity = 0.98
	)
	for _, n := range []int{5, 10, 20} {
		dx := length / float64(n)
		temp := make([]float64, n+1)
		for i := range temp {
			temp[i] = hot
		}
		steps := equilibrateNAFEMS(t, temp, 0.25*dx*dx/a, func(old, next []float64, dt float64) {
			next[0] = hot
			for i := 1; i < n; i++ {
				sum := old[i-1] + old[i+1] - 2*old[i]
				next[i] = old[i] + dt*cellTemperatureRate(old[i], ambient, sum, 0, a, dx)
			}
			transfer, err := faceHeatTransfer(EnvironmentVacuum, verticalFace, old[n], ambient, dx, emissivity)
			if err != nil {
				t.Fatal(err)
			}
			// The last node represents half a cell, so both fluxes have twice the weight.
			next[n] = old[n] + dt*cellTemperatureRate(old[n], ambient, 2*(old[n-1]-old[n]), 2*transfer.radiation*dx/k, a, dx)
		})
		t.Logf("T2: dx=%.0f mm, steps=%d, B=%.6f K", dx*1000, steps, temp[n])
		if math.Round(temp[n]) != 927 {
			t.Errorf("T2: got %.6f K, reference 927 K", temp[n])
		}
		// Independent steady-state balance in W/m², using absolute temperatures.
		in := k * (hot - temp[n]) / length
		out := emissivity * 5.67e-8 * (math.Pow(temp[n], 4) - math.Pow(ambient, 4))
		if math.Abs(in-out) > 0.01 {
			t.Errorf("T2: conductive flux %.6f, net radiative flux %.6f W/m²", in, out)
		}
	}
}

func TestNAFEMST4(t *testing.T) {
	// https://docs.software.vt.edu/abaqusv2025/English/SIMACAEBMKRefMap/simabmk-c-t4.htm
	const (
		k       = 52.
		h       = 750.
		ambient = 273.15
		hot     = ambient + 100
		// Only the steady solution matters. Time is scaled to unit diffusivity.
		a = 1.
	)
	prevError := math.Inf(1)
	for _, n := range []int{2, 4, 8} {
		dx := 0.2 / float64(n)
		nx, ny := 3*n, 5*n
		stride := nx + 1
		temp := make([]float64, stride*(ny+1))
		for p := range temp {
			temp[p] = ambient
		}
		for i := 0; i <= nx; i++ {
			temp[i] = hot
		}
		// Each exposed edge has a half-width control volume. At the top right
		// both edges lose heat. The left edge is insulated.
		b := 2 * h * dx / k
		dt := 0.9 * dx * dx / (a * (4 + 2*b))
		steps := equilibrateNAFEMS(t, temp, dt, func(old, next []float64, dt float64) {
			copy(next[:stride], old[:stride])
			for j := 1; j <= ny; j++ {
				for i := 0; i <= nx; i++ {
					p := j*stride + i
					left, right, up := p-1, p+1, p+stride
					weight := 0.
					if i == 0 {
						left = right
					}
					if i == nx {
						right = left
						weight += b
					}
					if j == ny {
						up = p - stride
						weight += b
					}
					sum := old[left] + old[right] + old[up] + old[p-stride] - 4*old[p]
					next[p] = old[p] + dt*cellTemperatureRate(old[p], ambient, sum, weight, a, dx)
				}
			}
		})
		e := temp[n*stride+nx] - ambient // E = (0.6, 0.2) m
		t.Logf("T4: dx=%.0f mm, steps=%d, E=%.6f °C", dx*1000, steps, e)
		err := math.Abs(e - 18.3)
		if err >= prevError || (n == 8 && math.Round(e*10) != 183) {
			t.Errorf("T4: got %.6f °C, reference 18.3 °C", e)
		}
		prevError = err
	}
}

// Advance all nodes from the same time level. The references are used only
// after convergence, never to choose the stopping point.
func equilibrateNAFEMS(t *testing.T, temp []float64, dt float64, advance func([]float64, []float64, float64)) int {
	t.Helper()
	old, next := temp, make([]float64, len(temp))
	for step := 1; step <= 100000; step++ {
		advance(old, next, dt)
		change := 0.
		for i, v := range next {
			change = math.Max(change, math.Abs(v-old[i]))
		}
		if math.IsNaN(change) || math.IsInf(change, 0) {
			t.Fatal("non-finite temperature change")
		}
		if change < 1e-9 {
			copy(temp, next)
			return step
		}
		old, next = next, old
	}
	t.Fatal("steady state not reached")
	return 0
}
