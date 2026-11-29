package simulator

import (
	"fmt"
	"maps"
	"math"
	"slices"
)

func (e *Engine) SimulateNext(duration float64) (*FailureEvent, error) {
	if e.state != Ready && e.state != Running {
		return nil, fmt.Errorf("cannot simulate in state %d", e.state)
	}
	if len(e.temperatures) == 0 || len(e.temperatures) != len(e.solidMask) {
		return nil, fmt.Errorf("physics parameters are not set")
	}

	end := e.time + duration
	if !positiveFinite(duration) || !positiveFinite(end) || end <= e.time {
		return nil, fmt.Errorf("duration must advance simulation time by a finite amount")
	}

	// make immutable
	run := *e
	run.temperatures = slices.Clone(e.temperatures)
	run.heatPoints = maps.Clone(e.heatPoints)
	if err := run.advanceUntil(end); err != nil {
		return nil, err
	}
	*e = run
	return e.GetFailure(), nil
}

func (e *Engine) advanceUntil(end float64) error {
	limit, ok := conductionStepLimit(e.physics.MaterialID, e.grid.CellSize)
	if !ok {
		return fmt.Errorf("invalid material or grid for conduction")
	}

	if err := e.checkSolidTemperatures(); err != nil || e.failure != nil {
		return err
	}

	rates := make([]float64, len(e.temperatures))
	fixed := make([]bool, len(rates))
	for e.time < end {
		step := min(limit, end-e.time)
		for _, source := range e.heatPoints {
			step = min(step, source.remaining)
		}

		if err := e.applySources(fixed); err != nil || e.failure != nil {
			return err
		}

		step, err := e.computeRates(rates, fixed, step)
		if err != nil {
			return err
		}
		if !positiveFinite(step) || e.time+step <= e.time {
			return fmt.Errorf("stable step is too small to advance time at %g s", e.time)
		}

		for i, rate := range rates {
			e.temperatures[i] += step * rate
		}
		e.time += step
		e.ageSources(step)
		e.state = Running

		if err := e.checkSolidTemperatures(); err != nil || e.failure != nil {
			return err
		}
	}
	return nil
}

// Compute every rate from the same field before updating any temperature.
func (e *Engine) computeRates(rates []float64, fixed []bool, step float64) (float64, error) {
	for i, t := range e.temperatures {
		if e.solidMask[i] == 0 || fixed[i] {
			rates[i] = 0
			continue
		}

		rate, stable, err := e.cellRate(i, t)
		if err != nil {
			return 0, fmt.Errorf("cell %d: %w", i, err)
		}
		rates[i] = rate
		step = min(step, stable)
	}
	return step, nil
}

func (e *Engine) ageSources(step float64) {
	for id, source := range e.heatPoints {
		source.remaining -= step
		if source.remaining <= 0 {
			delete(e.heatPoints, id)
		} else {
			e.heatPoints[id] = source
		}
	}
}

func (e *Engine) cellCenter(i int) Point3D {
	g := e.grid
	return Point3D{
		X: (float64(i%g.LengthX) + 0.5) * g.CellSize,
		Y: (float64(i/g.LengthX%g.LengthY) + 0.5) * g.CellSize,
		Z: (float64(i/(g.LengthX*g.LengthY)) + 0.5) * g.CellSize,
	}
}

func (e *Engine) applySources(fixed []bool) error {
	clear(fixed)
	if len(e.heatPoints) == 0 {
		return nil
	}
	for i, solid := range e.solidMask {
		if solid == 0 {
			continue
		}
		if target := e.heatTargetAt(e.cellCenter(i)); target > 0 {
			e.temperatures[i] = target
			fixed[i] = true
		}
	}
	return e.checkSolidTemperatures()
}

// returns error if no longer solid
func (e *Engine) checkSolidTemperatures() error {
	id := e.physics.MaterialID
	diff, cond := solidDiffusivity[id], solidConductivity[id]
	maxMeasured := freezingPointKelvin + float64(min((len(diff)-1)*20, (len(cond)-1)*100))
	firstDash := min(len(diff)*20, len(cond)*100)
	for i, t := range e.temperatures {
		if e.solidMask[i] == 0 {
			continue
		}
		if firstDash <= 1500 && t >= freezingPointKelvin+float64(firstDash) {
			kind := FailureMelt
			switch id {
			case MaterialGlass, MaterialConcrete, MaterialGranite, MaterialPlastic, MaterialWood:
				kind = FailureDestroy
			}
			e.failure = &FailureEvent{Kind: kind, MaterialID: id, Position: e.cellCenter(i), Temperature: t, Time: e.time}
			e.state = MaterialFailed
			return nil
		}
		if !(t >= freezingPointKelvin && t <= maxMeasured) {
			return fmt.Errorf("cell %d: %g K outside measured solid properties for %s", i, t, id)
		}
	}
	return nil
}

var cellFaces = [...]struct {
	dx, dy, dz  int
	orientation faceOrientation
}{
	{-1, 0, 0, verticalFace}, {1, 0, 0, verticalFace}, {0, -1, 0, downwardFace},
	{0, 1, 0, upwardFace}, {0, 0, -1, verticalFace}, {0, 0, 1, verticalFace},
}

func (e *Engine) cellRate(i int, t float64) (rate, stableStep float64, err error) {
	g := e.grid
	x, y, z := i%g.LengthX, i/g.LengthX%g.LengthY, i/(g.LengthX*g.LengthY)
	var neighborSum, hSum float64
	var neighbors int
	for _, face := range cellFaces {
		nx, ny, nz := x+face.dx, y+face.dy, z+face.dz
		if nx >= 0 && nx < g.LengthX && ny >= 0 && ny < g.LengthY && nz >= 0 && nz < g.LengthZ {
			j := nx + g.LengthX*(ny+g.LengthY*nz)
			if e.solidMask[j] != 0 {
				neighbors++
				neighborSum += e.temperatures[j] - t
				continue
			}
		}
		h, err := faceHeatTransfer(e.physics.EnvironmentID, face.orientation, t, e.physics.AmbientTemp, g.CellSize, defaultEmissivity(e.physics.MaterialID))
		if err != nil {
			return 0, 0, err
		}
		hSum += h
	}
	
	a, _ := diffusivityAt(e.physics.MaterialID, t)
	k, _ := conductivityAt(e.physics.MaterialID, t)
	surfaceWeight := hSum * g.CellSize / k
	weightPerSecond := a / (g.CellSize * g.CellSize) * (float64(neighbors) + surfaceWeight)
	return cellTemperatureRate(t, e.physics.AmbientTemp, neighborSum, surfaceWeight, a, g.CellSize), 1 / weightPerSecond, nil
}

func defaultEmissivity(id MaterialID) float64 {
	switch id {
	case MaterialGlass, MaterialConcrete, MaterialGranite, MaterialPlastic, MaterialWood:
		return 0.9
	default: // Assume an oxidized metal surface.
		return 0.8
	}
}

func (e *Engine) heatTargetAt(center Point3D) float64 {
	var target float64
	for _, source := range e.heatPoints {
		point := source.point
		dx := center.X - point.Position.X
		dy := center.Y - point.Position.Y
		dz := center.Z - point.Position.Z
		if dx*dx+dy*dy+dz*dz <= point.Radius*point.Radius {
			target = max(target, point.TargetTemp)
		}
	}
	return target
}

func positiveFinite(value float64) bool {
	return value > 0 && !math.IsInf(value, 0)
}
