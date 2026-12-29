package simulator

import (
	"fmt"
	"math"
)

type Engine struct {
	state EngineState

	grid              GridSpec
	solidMask         []uint8
	convectionLengths [3]float64 // indexed by faceOrientation
	physics           PhysicsParams
	temperatures      []float64

	time          float64
	intervalStart float64
	changes       []TemperatureChange // kelvin per cell over the last interval
	failure       *FailureEvent

	heatPoints      map[int]activeHeatPoint
	nextHeatPointID int
}

func NewEngine() *Engine {
	return &Engine{
		state:      Uninitialized,
		heatPoints: make(map[int]activeHeatPoint),
	}
}

var _ SimulatorEngine = (*Engine)(nil)

func (e *Engine) Init(shape ShapeData) error {
	if shape.Grid.LengthX <= 0 ||
		shape.Grid.LengthY <= 0 ||
		shape.Grid.LengthZ <= 0 ||
		!positiveFinite(shape.Grid.CellSize) {
		return fmt.Errorf("invalid grid dimensions")
	}

	cellCount := shape.Grid.LengthX *
		shape.Grid.LengthY *
		shape.Grid.LengthZ

	if len(shape.SolidMask) != cellCount {
		return fmt.Errorf(
			"solid mask length is %d, expected %d",
			len(shape.SolidMask),
			cellCount,
		)
	}

	if e.state == Running {
		return fmt.Errorf("cannot initialize engine while running")
	}

	*e = *NewEngine()
	e.state = Ready
	e.grid = shape.Grid
	e.solidMask = append([]uint8(nil), shape.SolidMask...)
	e.convectionLengths = shape.convectionLengths()
	return nil
}

func (e *Engine) SetPhysicsParams(params PhysicsParams) error {
	if e.state != Ready && e.state != MaterialFailed {
		return fmt.Errorf(
			"cannot set physics parameters in state %d",
			e.state,
		)
	}

	if !isValidMaterial(params.MaterialID) {
		return fmt.Errorf("unknown material: %q", params.MaterialID)
	}

	if !isValidEnvironment(params.EnvironmentID) {
		return fmt.Errorf("unknown environment: %q", params.EnvironmentID)
	}

	if !validTemperature(params.InitialTemp) {
		return fmt.Errorf("initial temperature must be at least 173.15 K")
	}

	if params.EnvironmentID == EnvironmentAir && !validTemperature(params.AmbientTemp) {
		return fmt.Errorf("air temperature must be at least 173.15 K")
	}
	if !positiveFinite(params.AmbientTemp) {
		return fmt.Errorf("ambient temperature must be positive")
	}

	temperatures := make([]float64, len(e.solidMask))
	for i, solid := range e.solidMask {
		if solid != 0 {
			temperatures[i] = params.InitialTemp
		} else {
			temperatures[i] = params.AmbientTemp
		}
	}

	e.physics = params
	e.temperatures = temperatures
	e.time = 0
	e.intervalStart = 0
	e.changes = nil
	e.failure = nil
	e.state = Ready
	return nil
}

func (e *Engine) AddHeatPoint(point HeatPoint) (int, error) {
	if e.state != Ready && e.state != Running {
		return 0, fmt.Errorf("cannot add heat point in state %d", e.state)
	}

	if !positiveFinite(point.Radius) || point.Radius < e.grid.CellSize {
		return 0, fmt.Errorf(
			"heat point radius must be at least %g",
			e.grid.CellSize,
		)
	}

	if !positiveFinite(point.Duration) {
		return 0, fmt.Errorf("heat point duration must be positive")
	}

	if !validTemperature(point.TargetTemp) {
		return 0, fmt.Errorf("target temperature must be at least 173.15 K")
	}

	if !point.Position.finite() {
		return 0, fmt.Errorf("heat point coordinates must be finite")
	}
	if !e.coversSolidCell(point) {
		return 0, fmt.Errorf("heat point covers no solid cell centers: move it or increase its radius")
	}

	id := e.nextHeatPointID
	e.heatPoints[id] = activeHeatPoint{point, point.Duration}
	e.nextHeatPointID++

	return id, nil
}

// Only scan the source's bounding box, including sources on an outer face.
func (e *Engine) coversSolidCell(point HeatPoint) bool {
	g := e.grid
	bounds := func(v float64, length int) (int, int) {
		cell := func(x float64) int {
			return int(max(0, min(x/g.CellSize, float64(length-1))))
		}
		return cell(v - point.Radius), cell(v + point.Radius)
	}
	x0, x1 := bounds(point.Position.X, g.LengthX)
	y0, y1 := bounds(point.Position.Y, g.LengthY)
	z0, z1 := bounds(point.Position.Z, g.LengthZ)
	for z := z0; z <= z1; z++ {
		for y := y0; y <= y1; y++ {
			for x := x0; x <= x1; x++ {
				i := x + g.LengthX*(y+g.LengthY*z)
				if e.solidMask[i] != 0 && point.covers(e.cellCenter(i)) {
					return true
				}
			}
		}
	}
	return false
}

func (e *Engine) RemoveHeatPoint(id int) error {
	if e.state != Ready && e.state != Running {
		return fmt.Errorf(
			"cannot remove heat point in state %d",
			e.state,
		)
	}

	if _, exists := e.heatPoints[id]; !exists {
		return fmt.Errorf("heat point %d does not exist", id)
	}

	delete(e.heatPoints, id)
	return nil
}

func (e *Engine) Reset() error {
	if e.state == Uninitialized {
		return fmt.Errorf("engine is not initialized")
	}

	if len(e.temperatures) != len(e.solidMask) {
		return fmt.Errorf("physics parameters are not set")
	}

	for i, solid := range e.solidMask {
		if solid != 0 {
			e.temperatures[i] = e.physics.InitialTemp
		} else {
			e.temperatures[i] = e.physics.AmbientTemp
		}
	}

	e.time = 0
	e.intervalStart = 0
	e.changes = nil
	e.failure = nil
	e.heatPoints = make(map[int]activeHeatPoint)
	e.nextHeatPointID = 0
	e.state = Ready

	return nil
}

func (e *Engine) GetState() EngineState {
	return e.state
}

func (e *Engine) GetTime() float64 {
	return e.time
}

func (e *Engine) GetFailure() *FailureEvent {
	if e.failure == nil {
		return nil
	}

	failure := *e.failure
	return &failure
}

func (e *Engine) GetGridView() (GridView, error) {
	if len(e.temperatures) != len(e.solidMask) || len(e.temperatures) == 0 {
		return GridView{}, fmt.Errorf("physics parameters are not set")
	}

	data := make([]float32, len(e.temperatures))
	for i, t := range e.temperatures {
		data[i] = float32(t)
	}
	return GridView{
		Grid:      e.grid,
		Data:      data,
		SolidMask: append([]uint8(nil), e.solidMask...),
	}, nil
}

func (e *Engine) GetRenderSnapshot(stride int) (RenderSnapshot, error) {
	if stride <= 0 {
		return RenderSnapshot{}, fmt.Errorf("stride must be positive")
	}

	if len(e.temperatures) != len(e.solidMask) || len(e.temperatures) == 0 {
		return RenderSnapshot{}, fmt.Errorf("physics parameters are not set")
	}

	lengthX := (e.grid.LengthX + stride - 1) / stride
	lengthY := (e.grid.LengthY + stride - 1) / stride
	lengthZ := (e.grid.LengthZ + stride - 1) / stride
	cellCount := lengthX * lengthY * lengthZ

	data := make([]float32, 0, cellCount)
	solidMask := make([]uint8, 0, cellCount)

	for z := 0; z < e.grid.LengthZ; z += stride {
		for y := 0; y < e.grid.LengthY; y += stride {
			for x := 0; x < e.grid.LengthX; x += stride {
				index := x + e.grid.LengthX*(y+e.grid.LengthY*z)
				data = append(data, float32(e.temperatures[index]))
				solidMask = append(solidMask, e.solidMask[index])
			}
		}
	}

	return RenderSnapshot{
		SourceGrid: e.grid,
		Stride:     stride,
		Data:       data,
		SolidMask:  solidMask,
	}, nil
}

func (p Point3D) finite() bool {
	return !math.IsNaN(p.X) && !math.IsInf(p.X, 0) &&
		!math.IsNaN(p.Y) && !math.IsInf(p.Y, 0) &&
		!math.IsNaN(p.Z) && !math.IsInf(p.Z, 0)
}

func (e *Engine) GetPoint(position Point3D) (float64, bool) {
	temp, i := e.samplePoint(position)
	return temp, i >= 0
}

// Return the interpolated reading and its strongest contributing solid cell.
func (e *Engine) samplePoint(position Point3D) (float64, int) {
	if len(e.temperatures) != len(e.solidMask) || len(e.temperatures) == 0 {
		return 0, -1
	}

	if !position.finite() {
		return 0, -1
	}

	if position.X < 0 || position.X > float64(e.grid.LengthX)*e.grid.CellSize ||
		position.Y < 0 || position.Y > float64(e.grid.LengthY)*e.grid.CellSize ||
		position.Z < 0 || position.Z > float64(e.grid.LengthZ)*e.grid.CellSize {
		return 0, -1
	}

	type sample struct {
		index  int
		weight float64
	}
	axis := func(value float64, length int) [2]sample {
		coordinate := value/e.grid.CellSize - 0.5
		coordinate = max(0, min(coordinate, float64(length-1)))
		lower := int(coordinate)
		fraction := coordinate - float64(lower)
		return [2]sample{{lower, 1 - fraction}, {min(lower+1, length-1), fraction}}
	}

	// Renormalize trilinear weights over the body only. Air cells store
	// ambient temperature and must not cool a surface reading.
	g := e.grid
	xs := axis(position.X, g.LengthX)
	ys := axis(position.Y, g.LengthY)
	zs := axis(position.Z, g.LengthZ)
	var sum, weight, largest float64
	selected := -1
	for _, z := range zs {
		for _, y := range ys {
			for _, x := range xs {
				i := x.index + g.LengthX*(y.index+g.LengthY*z.index)
				if e.solidMask[i] == 0 {
					continue
				}
				w := x.weight * y.weight * z.weight
				if w > largest {
					selected, largest = i, w
				}
				sum += w * e.temperatures[i]
				weight += w
			}
		}
	}
	if weight == 0 {
		return 0, -1
	}
	return sum / weight, selected
}

func isValidMaterial(id MaterialID) bool {
	_, ok := solidDiffusivity[id]
	return ok
}

func isValidEnvironment(id EnvironmentID) bool {
	switch id {
	case EnvironmentAir, EnvironmentVacuum:
		return true
	default:
		return false
	}
}
