package simulator

import (
	"fmt"
	"math"
)

// TemperatureChange sums signed increments (K) across the last SimulateNext call.
type TemperatureChange struct {
	Conduction float64 `json:"conduction"`
	Convection float64 `json:"convection"`
	Radiation  float64 `json:"radiation"`
	Source     float64 `json:"source"`
}

type EducationReport struct {
	Time          float64       `json:"time"`
	IntervalStart float64       `json:"intervalStart"`
	Physics       PhysicsParams `json:"physics"`
	CellSize      float64       `json:"cellSize"`
	SolidCells    int           `json:"solidCells"`
	MinTemp       float64       `json:"minTemp"`
	MaxTemp       float64       `json:"maxTemp"`
	MeanTemp      float64       `json:"meanTemp"`
	Cell          *CellReport   `json:"cell"`
}

type CellReport struct {
	Center           Point3D           `json:"center"`
	Temperature      float64           `json:"temperature"`
	PointTemperature float64           `json:"pointTemperature"`
	Change           TemperatureChange `json:"change"`
	Conductivity     float64           `json:"conductivity"`
	Diffusivity      float64           `json:"diffusivity"`
	ExposedFaces     int               `json:"exposedFaces"`
	HConvection      float64           `json:"hConvection"`
	HRadiation       float64           `json:"hRadiation"`
	Rayleigh         *float64          `json:"rayleigh"`
	Nusselt          *float64          `json:"nusselt"`
}

// GetEducationReport reads the current field without advancing model time.
func (e *Engine) GetEducationReport(position *Point3D) (EducationReport, error) {
	if len(e.temperatures) == 0 || len(e.temperatures) != len(e.solidMask) {
		return EducationReport{}, fmt.Errorf("physics parameters are not set")
	}
	r := EducationReport{
		Time: e.time, IntervalStart: e.intervalStart, Physics: e.physics, CellSize: e.grid.CellSize,
		MinTemp: math.Inf(1), MaxTemp: math.Inf(-1),
	}
	for i, t := range e.temperatures {
		if e.solidMask[i] == 0 {
			continue
		}
		r.SolidCells++
		r.MeanTemp += t
		r.MinTemp = min(r.MinTemp, t)
		r.MaxTemp = max(r.MaxTemp, t)
	}
	if r.SolidCells == 0 {
		return EducationReport{}, fmt.Errorf("grid contains no solid cells")
	}
	r.MeanTemp /= float64(r.SolidCells)
	if position == nil {
		return r, nil
	}
	reading, i := e.samplePoint(*position)
	if i < 0 {
		return r, nil
	}

	t := e.temperatures[i]
	ex, err := e.exchangeAt(i, t)
	if err != nil {
		return EducationReport{}, err
	}
	cell := CellReport{
		Center: e.cellCenter(i), Temperature: t, PointTemperature: reading,
		ExposedFaces: len(cellFaces) - ex.neighbors,
	}
	if e.changes != nil {
		cell.Change = e.changes[i]
	}
	cell.Conductivity, _ = conductivityAt(e.physics.MaterialID, t)
	cell.Diffusivity, _ = diffusivityAt(e.physics.MaterialID, t)
	if cell.ExposedFaces > 0 {
		n := float64(cell.ExposedFaces)
		cell.HConvection = ex.convection / n
		cell.HRadiation = ex.radiation / n
		if e.physics.EnvironmentID == EnvironmentAir {
			ra, nu := ex.rayleigh/n, ex.nusselt/n
			cell.Rayleigh, cell.Nusselt = &ra, &nu
		}
	}
	r.Cell = &cell
	return r, nil
}
