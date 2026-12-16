import { describe, expect, it } from 'vitest'
import { adbCandidates, headsetUrl, parseArgs, parseDevices, pickQuest } from './dev-quest.mjs'

// Real `adb devices -l` output from a Quest 2 on aylmo, 2026-12-17.
const QUEST_USB = 'List of devices attached\n1WMHHB6A5Z2156         device usb:3-3 product:hollywood model:Quest_2 device:hollywood transport_id:39\nemulator-5554          device product:grizzly model:Pixel_11_Pro device:grizzly transport_id:30\n'
const QUEST_ASKS = 'List of devices attached\r\n1WMHHB6A5Z2156         unauthorized usb:3-3 transport_id:39\r\n'

describe('dev-quest', () => {
    it('reads adb devices and picks the Quest, not the phone', () => {
        const devices = parseDevices(QUEST_USB)
        expect(devices).toHaveLength(2)
        expect(pickQuest(devices).device).toMatchObject({ serial: '1WMHHB6A5Z2156', transport: 'usb', model: 'Quest_2' })
    })
    it('says the headset is asking for permission', () => {
        expect(pickQuest(parseDevices(QUEST_ASKS)).reason).toMatch(/Always allow/)
    })
    it('says how to plug in when nothing is there', () => {
        expect(pickQuest(parseDevices('List of devices attached\n'), '', 'linux').reason).toMatch(/Developer Mode/)
        expect(pickQuest(parseDevices('List of devices attached\n'), '', 'win32').reason).toMatch(/ADB driver/)
    })
    it('names an offline device', () => {
        expect(pickQuest(parseDevices('List of devices attached\n1WMHHB6A5Z2156 offline usb:3-3 transport_id:2\n')).reason).toMatch(/offline/)
    })
    it('marks a wifi link', () => {
        const d = parseDevices('List of devices attached\n10.0.0.232:5555 device product:hollywood model:Quest_2 device:hollywood transport_id:4\n')
        expect(pickQuest(d).device.transport).toBe('wifi')
    })
    it('parses options and builds the headset address', () => {
        expect(parseArgs([])).toMatchObject({ port: 5173, path: '/algovrithm', stop: false })
        expect(parseArgs(['--port', '5306', '--path', 'x/y'])).toMatchObject({ port: 5306, path: '/x/y' })
        expect(() => parseArgs(['--port', 'abc'])).toThrow()
        expect(headsetUrl(5306, '/algovrithm')).toBe('http://localhost:5306/algovrithm')
    })
    it('looks for adb on Windows in the SDK folder', () => {
        const list = adbCandidates({ LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'win32', 'C:\\Users\\a')
        expect(list[0]).toBe('adb.exe')
        expect(list.some((p) => p.endsWith('adb.exe') && p.includes('platform-tools'))).toBe(true)
    })
})
