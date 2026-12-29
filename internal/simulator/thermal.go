package simulator

import (
	"fmt"
	"math"
	"slices"
	"sort"
)

const (
	MaterialPlastic     MaterialID = "plastic"
	MaterialWood        MaterialID = "wood"
	freezingPointKelvin            = 273.15
	minTemperature                 = freezingPointKelvin - 100
	gravity                        = 9.81
)

var failureTemp = map[MaterialID]float64{
	MaterialNickel: 1728.15, MaterialAluminum: 933.15, MaterialCopper: 1358.15,
	MaterialIron: 1811.15, MaterialPlatinum: 2041.15, MaterialGold: 1337.15,
	MaterialSilver: 1235.15, MaterialLead: 600.15, MaterialZinc: 692.15,
	MaterialMagnesium: 923.15, MaterialGlass: 873.15, MaterialConcrete: 523.15,
	MaterialGranite: 1023.15, MaterialPlastic: 393.15, MaterialWood: 523.15,
}

// температуропроводность
// From −100 °C in 20 K intervals (docs/report/src/materials.tex).
var solidDiffusivity = map[MaterialID][]float64{
	MaterialNickel: {
		34.4, 30.4, 27.7, 25.7, 23.8,
		22.0, 21.8, 21.6, 21.3, 21.1, 20.9, 20.7, 20.5, 20.2, 20.0,
		19.8, 19.6, 19.4, 19.1, 18.9, 18.7, 18.5, 18.3, 18.0, 17.8,
		17.6, 17.4, 17.2, 16.9, 16.7, 16.5, 16.3, 16.2, 16.0, 15.9,
		15.7, 15.5, 15.4, 15.2, 15.1, 14.9, 14.7, 14.6, 14.4, 14.3,
		14.1, 13.9, 13.8, 13.6, 13.5, 13.3, 13.1, 13.0, 12.8, 12.7,
		12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5,
		12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5, 12.5,
		12.5, 12.5, 12.5,
	},
	MaterialAluminum: {
		129.0, 115.6, 108.6, 104.4, 100.6,
		97.0, 96.5, 95.9, 95.4, 94.9, 94.3, 93.8, 93.3, 92.7, 92.2,
		91.7, 91.1, 90.6, 90.1, 89.5, 89.0, 88.4, 87.8, 87.2, 86.6,
		86.0, 85.4, 84.8, 84.2, 83.6, 83.0, 82.4, 81.8, 81.2, 80.6,
		80.0, 80.0, 80.0,
	},
	MaterialCopper: {
		141.1, 128.7, 122.5, 119.0, 115.7,
		112.5, 112.0, 111.5, 111.0, 110.5, 110.0, 109.6, 109.2, 108.8, 108.4,
		108.0, 107.6, 107.2, 106.8, 106.4, 106.0, 105.8, 105.6, 105.4, 105.2,
		105.0, 104.8, 104.6, 104.4, 104.2, 104.0, 103.8, 103.6, 103.4, 103.2,
		103.0, 102.8, 102.6, 102.4, 102.2, 102.0, 101.8, 101.6, 101.4, 101.2,
		101.0, 100.8, 100.6, 100.4, 100.2, 100.0, 100.0, 100.0, 100.0, 100.0,
		100.0, 100.0, 100.0, 100.0,
	},
	MaterialIron: {
		35.5, 31.2, 28.3, 26.0, 23.9,
		22.0, 21.9, 21.7, 21.6, 21.4, 21.2, 21.1, 20.9, 20.8, 20.6,
		20.5, 20.4, 20.2, 20.1, 19.9, 19.8, 19.6, 19.4, 19.3, 19.1,
		19.0, 18.8, 18.6, 18.5, 18.3, 18.1, 17.9, 17.8, 17.6, 17.4,
		17.2, 17.1, 16.9, 16.7, 16.6, 16.4, 16.2, 16.0, 15.8, 15.7,
		15.5, 15.3, 15.2, 15.0, 14.8, 14.6, 14.4, 14.3, 14.1, 13.9,
		13.8, 13.6, 13.4, 13.2, 13.1, 12.9, 12.7, 12.5, 12.3, 12.2,
		12.0, 12.0, 12.0, 12.0, 12.0, 12.0, 12.0, 12.0, 12.0, 12.0,
		12.0, 12.0, 12.0, 12.0, 12.0, 12.0,
	},
	MaterialPlatinum: {
		28.1, 26.7, 25.9, 25.4, 24.9,
		24.4, 24.4, 24.4, 24.5, 24.5, 24.5, 24.5, 24.6, 24.6, 24.6,
		24.6, 24.7, 24.7, 24.7, 24.7, 24.8, 24.8, 24.8, 24.8, 24.9,
		24.9, 24.9, 24.9, 25.0, 25.0, 25.0, 25.0, 25.0, 25.1, 25.1,
		25.1, 25.1, 25.1, 25.1, 25.2, 25.2, 25.2, 25.2, 25.2, 25.2,
		25.3, 25.3, 25.3, 25.3, 25.3, 25.4, 25.4, 25.4, 25.4, 25.4,
		25.4, 25.5, 25.5, 25.5, 25.5, 25.5, 25.6, 25.6, 25.6, 25.6,
		25.6, 25.6, 25.7, 25.7, 25.7, 25.7, 25.7, 25.7, 25.8, 25.8,
		25.8, 25.8, 25.8, 25.8, 25.8, 25.8,
	},
	MaterialGold: {
		142.5, 135.4, 131.8, 129.8, 127.9,
		126.0, 125.5, 124.9, 124.4, 123.9, 123.3, 122.8, 122.3, 121.7, 121.2,
		120.7, 120.1, 119.6, 119.1, 118.5, 118.0, 117.5, 116.9, 116.4, 115.9,
		115.3, 114.8, 114.3, 113.7, 113.2, 112.7, 112.1, 111.6, 111.1, 110.5,
		110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0,
		110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 110.0,
		110.0, 110.0, 110.0,
	},
	MaterialSilver: {
		184.6, 178.0, 174.6, 172.9, 171.1,
		169.4, 168.7, 167.9, 167.2, 166.4, 165.7, 165.0, 164.2, 163.5, 162.7,
		162.0, 161.3, 160.5, 159.8, 159.0, 158.3, 157.8, 157.3, 156.9, 156.4,
		155.9, 155.4, 154.9, 154.5, 154.0, 153.5, 153.0, 152.5, 152.1, 151.6,
		151.1, 150.5, 149.9, 149.3, 148.7, 148.1, 147.5, 146.9, 146.4, 145.8,
		145.2, 144.6, 144.0, 143.4, 142.8, 142.2, 142.2, 142.2,
	},
	MaterialLead: {
		26.0, 25.7, 25.3, 24.9, 24.4,
		24.0, 23.8, 23.5, 23.3, 23.1, 22.8, 22.6, 22.4, 22.1, 21.9,
		21.7, 21.4, 21.2, 21.0, 20.7, 20.5, 20.5,
	},
	MaterialZinc: {
		48.4, 45.7, 44.3, 43.5, 42.8,
		42.0, 41.7, 41.4, 41.1, 40.8, 40.5, 40.2, 39.9, 39.6, 39.3,
		39.0, 38.7, 38.4, 38.1, 37.8, 37.5, 37.2, 36.9, 36.6, 36.3,
		36.0,
	},
	MaterialMagnesium: {
		113.0, 106.3, 102.8, 100.6, 98.6,
		97.0, 96.3, 95.5, 94.8, 94.1, 93.3, 92.6, 91.9, 91.1, 90.4,
		89.7, 88.9, 88.2, 87.5, 86.7, 86.0, 85.3, 84.5, 83.8, 83.1,
		82.3, 81.6, 80.9, 80.1, 79.4, 78.7, 77.9, 77.2, 76.5, 75.7,
		75.0, 75.0, 75.0,
	},
	MaterialGlass: {
		0.54, 0.54, 0.54, 0.55, 0.55,
		0.55, 0.55, 0.55, 0.56, 0.56, 0.56, 0.56, 0.57, 0.57, 0.57,
		0.57, 0.58, 0.58, 0.58, 0.58, 0.58, 0.59, 0.59, 0.59, 0.59,
		0.60, 0.60, 0.60, 0.60, 0.61, 0.61, 0.61, 0.61, 0.62, 0.62,
		0.62,
	},
	MaterialConcrete: {
		0.56, 0.56, 0.56, 0.55, 0.55,
		0.55, 0.55, 0.55, 0.54, 0.54, 0.54, 0.54, 0.54, 0.53, 0.53,
		0.53, 0.53, 0.53, 0.52, 0.52, 0.52, 0.52, 0.52, 0.51, 0.51,
		0.51, 0.51, 0.51, 0.50, 0.50, 0.50, 0.50, 0.50, 0.49, 0.49,
		0.49, 0.49, 0.49, 0.48, 0.48, 0.48, 0.48, 0.48, 0.47, 0.47,
		0.47, 0.47, 0.47, 0.46, 0.46, 0.46, 0.46, 0.46, 0.45, 0.45,
		0.45,
	},
	MaterialGranite: {
		1.41, 1.41, 1.41, 1.40, 1.40,
		1.40, 1.39, 1.39, 1.38, 1.38, 1.37, 1.36, 1.36, 1.35, 1.35,
		1.34, 1.33, 1.33, 1.32, 1.32, 1.31, 1.30, 1.30, 1.29, 1.29,
		1.28, 1.27, 1.27, 1.26, 1.26, 1.25, 1.24, 1.24, 1.23, 1.23,
		1.22, 1.21, 1.21, 1.20, 1.20, 1.19, 1.18, 1.18, 1.17, 1.17,
		1.16, 1.15, 1.15, 1.14, 1.14, 1.13, 1.12, 1.12, 1.11, 1.11,
		1.10, 1.10, 1.10, 1.10, 1.10, 1.10, 1.10, 1.10, 1.10, 1.10,
		1.10, 1.10, 1.10,
	},
	MaterialPlastic: {
		0.21, 0.21, 0.21, 0.20, 0.20,
		0.20, 0.19, 0.19, 0.18, 0.18, 0.17, 0.17, 0.16, 0.15, 0.15,
		0.14, 0.14, 0.13, 0.13, 0.12,
	},
	MaterialWood: {
		0.19, 0.19, 0.19, 0.18, 0.18,
		0.18, 0.18, 0.18, 0.17, 0.17, 0.17, 0.17, 0.16, 0.16, 0.16,
		0.16, 0.16, 0.15, 0.15, 0.15,
	},
}

// теплопроводность
var solidConductivity = map[MaterialID][]float64{
	MaterialNickel: {
		87.1, 82.8, 78.4, 74.1, 69.7, 65.3, 62.2, 59.0, 55.8, 52.7,
		49.5, 49.5, 49.5, 49.5, 49.5,
	},
	MaterialAluminum: {
		235.7, 229.1, 222.8, 216.3, 209.0, 201.7, 194.4,
	},
	MaterialCopper: {
		388.1, 379.5, 372.6, 365.7, 362.2, 358.8, 355.3, 351.9, 348.4, 345.0,
		345.0,
	},
	MaterialIron: {
		78.1, 75.2, 72.8, 70.3, 67.4, 64.2, 61.0, 58.2, 55.0, 51.8,
		49.0, 45.8, 42.6, 42.6, 42.6, 42.6,
	},
	MaterialPlatinum: {
		69.6, 69.9, 70.2, 70.8, 71.0, 71.3, 71.6, 71.9, 72.2, 72.5,
		72.5, 72.7, 73.0, 73.3, 73.6, 73.6,
	},
	MaterialGold: {
		313.7, 307.0, 300.5, 293.8, 287.1, 280.6, 273.9, 273.9, 273.9, 273.9,
		273.9,
	},
	MaterialSilver: {
		418.0, 408.9, 399.7, 390.6, 384.7, 378.8, 372.8, 365.4, 358.3, 350.9,
	},
	MaterialLead: {
		35.1, 33.4, 31.7, 30.0,
	},
	MaterialZinc: {
		117.0, 112.8, 108.6, 104.4, 100.2,
	},
	MaterialMagnesium: {
		173.0, 166.4, 160.0, 153.4, 146.8, 140.4, 133.8,
	},
	MaterialGlass: {
		1.16, 1.18, 1.20, 1.22, 1.26,
	},
	MaterialConcrete: {
		1.11, 1.09, 1.07, 1.05, 1.03, 1.01, 0.99, 0.97, 0.95, 0.93,
		0.91,
	},
	MaterialGranite: {
		2.99, 2.92, 2.86, 2.79, 2.73, 2.67, 2.60, 2.54, 2.47, 2.41,
		2.35, 2.35, 2.35,
	},
	MaterialPlastic: {
		0.46, 0.39, 0.32,
	},
	MaterialWood: {
		0.15, 0.15, 0.14,
	},
}

// Conductivity below 0 °C uses 20 K intervals instead of 100 K.
// Values from docs/report/src/materials.tex, −100 through 0 °C.
var coldConductivity = map[MaterialID][]float64{
	MaterialNickel:    {107.7, 103.8, 99.7, 95.5, 91.3, 87.1},
	MaterialAluminum:  {245.2, 238.1, 235.7, 235.7, 235.7, 235.7},
	MaterialCopper:    {417.4, 404.2, 397.6, 394.5, 391.3, 388.1},
	MaterialIron:      {96.1, 92.9, 89.3, 85.6, 81.8, 78.1},
	MaterialPlatinum:  {71.7, 70.9, 70.4, 70.1, 69.9, 69.6},
	MaterialGold:      {323.9, 320.7, 318.6, 316.9, 315.3, 313.7},
	MaterialSilver:    {424.3, 420.3, 418.8, 418.5, 418.3, 418.0},
	MaterialLead:      {37.5, 37.2, 36.7, 36.2, 35.6, 35.1},
	MaterialZinc:      {121.6, 119.7, 118.7, 118.1, 117.6, 117.0},
	MaterialMagnesium: {179.6, 178.3, 177.0, 175.6, 174.3, 173.0},
	MaterialGlass:     {1.14, 1.14, 1.15, 1.15, 1.16, 1.16},
	MaterialConcrete:  {1.13, 1.13, 1.12, 1.12, 1.11, 1.11},
	MaterialGranite:   {3.06, 3.05, 3.03, 3.02, 3.00, 2.99},
	MaterialPlastic:   {0.53, 0.52, 0.50, 0.49, 0.47, 0.46},
	MaterialWood:      {0.15, 0.15, 0.15, 0.15, 0.15, 0.15},
}

// Air below freezing, −100, −50 and 0 °C. The shared endpoint matches dryAir.
// https://dpva.ru/Guide/GuideMedias/GuideAir/AirMaihHeatPropAndPrandtl/
type airTable struct{ conductivity, viscosity, prandtl []float64 }

var coldAir = airTable{
	conductivity: []float64{0.0160, 0.0204, 0.0243},
	viscosity:    []float64{5.95, 9.55, 13.30},
	prandtl:      []float64{0.74, 0.725, 0.71},
}

var dryAir = airTable{
	conductivity: []float64{
		0.0243, 0.0314, 0.0398, 0.0446, 0.0507, 0.0565, 0.0618, 0.0668, 0.0715, 0.0759,
		0.0800, 0.0837, 0.0871, 0.0903, 0.0933, 0.0961,
	},
	viscosity: []float64{
		13.3, 23.1, 34.9, 48.3, 63.1, 79.4, 96.9, 115.4, 134.8, 155.1,
		177.1, 200.0, 224.0, 249.0, 275.0, 302.0,
	},
	prandtl: []float64{
		0.71, 0.70, 0.69, 0.68, 0.68, 0.68, 0.68, 0.69, 0.70, 0.70,
		0.70, 0.71, 0.71, 0.71, 0.71, 0.71,
	},
}

func validTemperature(t float64) bool {
	return t >= math.Nextafter(minTemperature, math.Inf(-1)) && !math.IsInf(t, 1)
}

// interpolateCurve accepts kelvin and returns interpolated value
func interpolateCurve(values []float64, start, spacing, temperature float64) (float64, bool) {
	// A JS conversion of −100 °C can round one ULP below 173.15 K.
	if temperature < start && temperature >= math.Nextafter(start, math.Inf(-1)) {
		temperature = start
	}
	if len(values) == 0 || !(temperature >= start && temperature <= start+float64(len(values)-1)*spacing) {
		return 0, false
	}
	knot := func(i int) float64 {
		return start + float64(i)*spacing
	}
	upper := sort.Search(len(values), func(i int) bool {
		return knot(i) >= temperature
	})

	if knot(upper) == temperature {
		return values[upper], true
	}
	lower := upper - 1
	fraction := (temperature - knot(lower)) / spacing
	return values[lower] + fraction*(values[upper]-values[lower]), true
}

func solidPropertyAt(values []float64, start, spacing, temperature float64) (float64, bool) {
	last := start + float64(len(values)-1)*spacing
	return interpolateCurve(values, start, spacing, min(temperature, last))
}

func diffusivityAt(material MaterialID, temperature float64) (float64, bool) {
	value, ok := solidPropertyAt(solidDiffusivity[material], minTemperature, 20, temperature)
	return value * 1e-6, ok
}

func conductivityAt(material MaterialID, temperature float64) (float64, bool) {
	if temperature < freezingPointKelvin {
		return interpolateCurve(coldConductivity[material], minTemperature, 20, temperature)
	}
	return solidPropertyAt(solidConductivity[material], freezingPointKelvin, 100, temperature)
}

// conductionStepLimit returns interior stability limit in seconds.
func conductionStepLimit(material MaterialID, cellSize float64) (float64, bool) {
	curve := solidDiffusivity[material]
	if len(curve) == 0 || !(cellSize > 0) || math.IsInf(cellSize, 0) {
		return 0, false
	}
	return cellSize * cellSize / (6 * slices.Max(curve) * 1e-6), true
}

type faceOrientation uint8

const (
	verticalFace faceOrientation = iota
	upwardFace
	downwardFace
)

// Use the solid's height for vertical plates and footprint area/perimeter
// for horizontal plates. The bounding rectangle approximates non-box shapes.
func (s ShapeData) convectionLengths() [3]float64 {
	g := s.Grid
	minX, minY, minZ := g.LengthX, g.LengthY, g.LengthZ
	maxX, maxY, maxZ := -1, -1, -1
	for i, solid := range s.SolidMask {
		if solid == 0 {
			continue
		}
		x, y, z := i%g.LengthX, i/g.LengthX%g.LengthY, i/(g.LengthX*g.LengthY)
		minX, maxX = min(minX, x), max(maxX, x)
		minY, maxY = min(minY, y), max(maxY, y)
		minZ, maxZ = min(minZ, z), max(maxZ, z)
	}
	if maxX < 0 {
		return [3]float64{}
	}
	width := float64(maxX-minX+1) * g.CellSize
	height := float64(maxY-minY+1) * g.CellSize
	depth := float64(maxZ-minZ+1) * g.CellSize
	horizontal := width * depth / (2 * (width + depth))
	return [3]float64{verticalFace: height, upwardFace: horizontal, downwardFace: horizontal}
}

func nusseltNumber(face faceOrientation, rayleigh, prandtl float64, hotSurface bool) float64 {
	var nu float64
	switch {
	case face == verticalFace:
		correction := math.Pow(1+math.Pow(0.492/prandtl, 9.0/16), 8.0/27)
		base := 0.825 + 0.387*math.Pow(rayleigh, 1.0/6)/correction
		nu = base * base
	case (face == upwardFace) != hotSurface:
		nu = 0.27 * math.Pow(rayleigh, 0.25)
	case rayleigh <= 1e7:
		nu = 0.54 * math.Pow(rayleigh, 0.25)
	default:
		nu = 0.15 * math.Cbrt(rayleigh)
	}
	// The low-Ra model uses conduction as a floor, not a fixed value.
	if rayleigh < 1708 {
		return max(1, nu)
	}
	return nu
}

func radiationCoefficient(surface, ambient, emissivity float64) float64 {
	const stefanBoltzmann = 5.67e-8
	return emissivity * stefanBoltzmann * (surface + ambient) * (surface*surface + ambient*ambient)
}

type faceTransfer struct {
	convection, radiation float64
	rayleigh, nusselt     float64
}

// Temperatures are kelvin, length is metres, and emissivity is in [0, 1].
func faceHeatTransfer(environment EnvironmentID, face faceOrientation, surface, ambient, length, emissivity float64) (faceTransfer, error) {
	if !(surface > 0 && ambient > 0 && length > 0 && emissivity >= 0 && emissivity <= 1) ||
		math.IsInf(surface, 0) || math.IsInf(ambient, 0) || math.IsInf(length, 0) || face > downwardFace {
		return faceTransfer{}, fmt.Errorf("invalid surface heat-transfer parameters")
	}

	radiation := radiationCoefficient(surface, ambient, emissivity)
	switch environment {
	case EnvironmentVacuum:
		return faceTransfer{radiation: radiation}, nil
	case EnvironmentAir:
	default:
		return faceTransfer{}, fmt.Errorf("unknown environment: %q", environment)
	}

	film := (surface + ambient) / 2
	table, start, spacing := &dryAir, float64(freezingPointKelvin), 100.0
	if film < freezingPointKelvin {
		table, start, spacing = &coldAir, minTemperature, 50
	}
	conductivity, ok := interpolateCurve(table.conductivity, start, spacing, film)
	if !ok {
		return faceTransfer{}, fmt.Errorf("film temperature %g K outside dry-air table", film)
	}

	viscosity, _ := interpolateCurve(table.viscosity, start, spacing, film)
	prandtl, _ := interpolateCurve(table.prandtl, start, spacing, film)
	viscosity *= 1e-6
	airDiffusivity := viscosity / prandtl
	rayleigh := gravity * math.Abs(surface-ambient) * length * length * length / (film * viscosity * airDiffusivity)
	nusselt := nusseltNumber(face, rayleigh, prandtl, surface > ambient)
	return faceTransfer{radiation: radiation, convection: nusselt * conductivity / length, rayleigh: rayleigh, nusselt: nusselt}, nil
}

func cellTemperatureRate(current, ambient, neighborDifferenceSum, surfaceWeight, diffusivity, cellSize float64) float64 {
	return diffusivity / (cellSize * cellSize) * (neighborDifferenceSum + surfaceWeight*(ambient-current))
}
