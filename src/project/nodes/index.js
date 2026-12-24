import { TOP_TYPE_IDS } from '../tops/topOperators.js'
import { computeTopOutput } from '../tops/topRuntime.js'
import { VJ_DECK_TYPE } from '../tops/vjDeck.js'
import { computeOutput as colourCombine } from './colour.combine/runtime.js'
import { computeOutput as colourRamp } from './colour.ramp/runtime.js'
import { computeOutput as colourSplit } from './colour.split/runtime.js'
import { computeOutput as deviceKeyboard } from './device.keyboard/runtime.js'
import { computeOutput as deviceDmxIn } from './device.dmx.in/runtime.js'
import { computeOutput as deviceVisitor } from './device.visitor/runtime.js'
import { computeOutput as deviceTilt } from './device.tilt/runtime.js'
import { computeOutput as deviceDmxOut } from './device.dmx.out/runtime.js'
import { computeOutput as deviceOscIn } from './device.osc.in/runtime.js'
import { computeOutput as deviceOscOut } from './device.osc.out/runtime.js'
import { computeMidiControl, computeMidiIn } from './device.midi/runtime.js'
import { computeOutput as lightEngine } from './light.engine/runtime.js'
import { LIGHT_ENGINE_TYPES } from './light.engine/types.js'
import { computeOutput as lightLamp } from './light.lamp/runtime.js'
import { computeOutput as lightDesk } from './light.desk/runtime.js'
import { computeOutput as lightDecode } from './light.decode/runtime.js'
import { computeOutput as lightApc40 } from './light.apc40/runtime.js'
import { computeOutput as lightCues } from './light.cues/runtime.js'
import { computeOutput as deviceLaserOut } from './device.laser.out/runtime.js'
import { computeOutput as streamRecorder } from './stream.recorder/runtime.js'
import { computeOutput as streamStill } from './stream.still/runtime.js'
import { computeOutput as laserShape } from './laser.shape/runtime.js'
import { computeOutput as laserTrace } from './laser.trace/runtime.js'
import { computeOutput as laserMerge } from './laser.merge/runtime.js'
import { computeOutput as signalBeat } from './signal.beat/runtime.js'
import { computeOutput as signalBeatGrid } from './signal.beatgrid/runtime.js'
import { computeOutput as laserFile } from './laser.file/runtime.js'
import { computeOutput as laserText } from './laser.text/runtime.js'
import { computeOutput as deviceMidiOut } from './device.midi.out/runtime.js'
import { computeOutput as deviceMeshIn } from './device.mesh.in/runtime.js'
import { computeOutput as deviceMeshOut } from './device.mesh.out/runtime.js'
import { computeOutput as geomArray } from './geom.array/runtime.js'
import { computeOutput as geomCone } from './geom.cone/runtime.js'
import { computeOutput as geomCylinder } from './geom.cylinder/runtime.js'
import { computeOutput as geomTorus } from './geom.torus/runtime.js'
import { computeOutput as geomTransform } from './geom.transform/runtime.js'
import { computeOutput as mathClamp } from './math.clamp/runtime.js'
import { computeOutput as mathOp } from './math.op/runtime.js'
import { computeOutput as mathExtremes } from './math.extremes/runtime.js'
import { computeOutput as mathMix } from './math.mix/runtime.js'
import { computeOutput as mathRange } from './math.range/runtime.js'
import { computeOutput as mathRound } from './math.round/runtime.js'
import { computeOutput as timeClock } from './time/runtime.js'
import { computeOutput as logicCombine } from './logic.combine/runtime.js'
import { computeOutput as logicCompare } from './logic.compare/runtime.js'
import { computeOutput as logicRoute } from './logic.route/runtime.js'
import { computeOutput as logicToggle } from './logic.toggle/runtime.js'
import { computeOutput as mediaAudioLevels } from './media.audio/runtime.js'
import { computeOutput as mediaVideoFrame } from './media.video/runtime.js'
import { computeOutput as signalCounter } from './signal.counter/runtime.js'
import { computeOutput as signalCue } from './signal.cue/runtime.js'
import { computeOutput as signalDelay } from './signal.delay/runtime.js'
import { computeOutput as signalFlash } from './signal.flash/runtime.js'
import { computeOutput as signalEase } from './signal.ease/runtime.js'
import { computeOutput as signalHold } from './signal.hold/runtime.js'
import { computeOutput as signalLag } from './signal.lag/runtime.js'
import { computeOutput as signalLfo } from './signal.lfo/runtime.js'
import { computeOutput as signalSpeed } from './signal.speed/runtime.js'
import { computeOutput as signalTimer } from './signal.timer/runtime.js'
import { computeOutput as signalTrigger } from './signal.trigger/runtime.js'
import { computeOutput as viewButton } from './view.button/runtime.js'
import { computeOutput as viewList } from './view.list/runtime.js'
import { computeOutput as viewPad } from './view.pad/runtime.js'
import { computeOutput as viewSlider } from './view.slider/runtime.js'
import { computeOutput as viewQrCode } from './view.qrcode/runtime.js'
import { computeOutput as viewText } from './view.text/runtime.js'
import { computeOutput as viewTimeline } from './view.timeline/runtime.js'
import { computeOutput as geomCircle } from './geom.circle/runtime.js'
import { computeOutput as geomLine } from './geom.line/runtime.js'
import { computeOutput as valueNoise } from './value.noise/runtime.js'
import { computeOutput as valueRandom } from './value.random/runtime.js'
import { computeOutput as vectorAim } from './vector.aim/runtime.js'
import { computeOutput as vectorCombine } from './vector.combine/runtime.js'
import { computeOutput as vectorCross } from './vector.cross/runtime.js'
import { computeOutput as vectorDirection } from './vector.direction/runtime.js'
import { computeOutput as vectorDistance } from './vector.distance/runtime.js'
import { computeOutput as vectorDot } from './vector.dot/runtime.js'
import { computeOutput as vectorRotation } from './vector.rotation/runtime.js'
import { computeOutput as vectorSplit } from './vector.split/runtime.js'

// Colocated node runtimes — the lookup-first side of the registry plan.
// nodeGraphRuntime consults this map BEFORE its type switch; a type lives in
// exactly one of the two (nodeRuntimes.test.js holds that both ways), and
// every new operator lands here, in its own folder, so the dispatchers stop
// growing. Runtimes receive ONLY what they're handed — (node, portId,
// { input, asNumber, context }) — and import nothing from the graph runtime,
// which keeps the dependency one-way.
export const NODE_RUNTIMES = new Map([
    // Every picture operator shares one runtime: its picture stays on the GPU.
    ...TOP_TYPE_IDS.map((typeId) => [typeId, computeTopOutput]),
    // The deck's picture is its expanded operators' — the same null on `out`.
    [VJ_DECK_TYPE, computeTopOutput],
    ['colour.combine', colourCombine],
    ['colour.ramp', colourRamp],
    ['colour.split', colourSplit],
    ['device.keyboard', deviceKeyboard],
    ['device.midi.in', computeMidiIn],
    ['device.midi.control', computeMidiControl],
    ['device.dmx.in', deviceDmxIn],
    ['device.visitor', deviceVisitor],
    ['device.tilt', deviceTilt],
    ['device.dmx.out', deviceDmxOut],
    ['device.osc.in', deviceOscIn],
    ['device.osc.out', deviceOscOut],
    ['light.lamp', lightLamp],
    ...[...LIGHT_ENGINE_TYPES].map((typeId) => [typeId, lightEngine]),
    ['light.desk', lightDesk],
    ['light.decode', lightDecode],
    ['light.apc40', lightApc40],
    ['light.cues', lightCues],
    ['device.laser.out', deviceLaserOut],
    ['laser.shape', laserShape],
    ['laser.trace', laserTrace],
    ['laser.merge', laserMerge],
    ['signal.beat', signalBeat],
    ['signal.beatgrid', signalBeatGrid],
    ['laser.file', laserFile],
    ['laser.text', laserText],
    ['device.midi.out', deviceMidiOut],
    ['device.mesh.in', deviceMeshIn],
    ['device.mesh.out', deviceMeshOut],

    ['stream.recorder', streamRecorder],
    ['stream.still', streamStill],
    ['geom.array', geomArray],
    ['geom.cone', geomCone],
    ['geom.cylinder', geomCylinder],
    ['geom.torus', geomTorus],
    ['geom.transform', geomTransform],
    ['math.clamp', mathClamp],
    ['math.op', mathOp],
    ['math.extremes', mathExtremes],
    ['math.mix', mathMix],
    ['math.range', mathRange],
    ['math.round', mathRound],
    ['time', timeClock],
    ['logic.combine', logicCombine],
    ['logic.compare', logicCompare],
    ['logic.route', logicRoute],
    ['logic.toggle', logicToggle],
    ['media.audio', mediaAudioLevels],
    ['media.video', mediaVideoFrame],
    ['signal.counter', signalCounter],
    ['signal.cue', signalCue],
    ['signal.delay', signalDelay],
    ['signal.flash', signalFlash],
    ['signal.ease', signalEase],
    ['signal.hold', signalHold],
    ['signal.lag', signalLag],
    ['signal.lfo', signalLfo],
    ['signal.speed', signalSpeed],
    ['signal.timer', signalTimer],
    ['signal.trigger', signalTrigger],
    ['geom.circle', geomCircle],
    ['geom.line', geomLine],
    ['value.noise', valueNoise],
    ['value.random', valueRandom],
    ['vector.aim', vectorAim],
    ['vector.combine', vectorCombine],
    ['vector.cross', vectorCross],
    ['vector.direction', vectorDirection],
    ['vector.distance', vectorDistance],
    ['vector.dot', vectorDot],
    ['vector.rotation', vectorRotation],
    ['vector.split', vectorSplit],
    ['view.button', viewButton],
    ['view.list', viewList],
    ['view.pad', viewPad],
    ['view.slider', viewSlider],
    ['view.qrcode', viewQrCode],
    ['view.text', viewText],
    ['view.timeline', viewTimeline],
])
