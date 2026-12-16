import { describe, expect, it } from 'vitest'
import { adbCandidates, devTreeFor, headsetUrl, landedTab, needsWifiDoor, parseArgs, parseConnect, parseDevices, pickQuest } from './dev-quest.mjs'

// The shape of real `adb devices -l` output from a Quest 2 by USB (serial and address made up).
const QUEST_USB = 'List of devices attached\n1WMHHQUESTTEST         device usb:3-3 product:hollywood model:Quest_2 device:hollywood transport_id:39\nemulator-5554          device product:grizzly model:Pixel_11_Pro device:grizzly transport_id:30\n'
const QUEST_ASKS = 'List of devices attached\r\n1WMHHQUESTTEST         unauthorized usb:3-3 transport_id:39\r\n'

describe('dev-quest', () => {
    it('reads adb devices and picks the Quest, not the phone', () => {
        const devices = parseDevices(QUEST_USB)
        expect(devices).toHaveLength(2)
        expect(pickQuest(devices).device).toMatchObject({ serial: '1WMHHQUESTTEST', transport: 'usb', model: 'Quest_2' })
    })
    it('says the headset is asking for permission', () => {
        expect(pickQuest(parseDevices(QUEST_ASKS)).reason).toMatch(/Always allow/)
    })
    it('says how to plug in when nothing is there', () => {
        expect(pickQuest(parseDevices('List of devices attached\n'), '', 'linux').reason).toMatch(/Developer Mode/)
        expect(pickQuest(parseDevices('List of devices attached\n'), '', 'win32').reason).toMatch(/ADB driver/)
    })
    it('names an offline device', () => {
        expect(pickQuest(parseDevices('List of devices attached\n1WMHHQUESTTEST offline usb:3-3 transport_id:2\n')).reason).toMatch(/offline/)
    })
    it('marks a wifi link', () => {
        const d = parseDevices('List of devices attached\n192.0.2.10:5555 device product:hollywood model:Quest_2 device:hollywood transport_id:4\n')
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
    it('reads --connect and uses it as the headset serial', () => {
        expect(parseConnect('10.0.0.5')).toBe('10.0.0.5:5555')
        expect(parseConnect('127.0.0.1:5556')).toBe('127.0.0.1:5556')
        expect(() => parseConnect('bad host!')).toThrow()
        expect(parseArgs(['--connect', '127.0.0.1:5556'])).toMatchObject({ connect: '127.0.0.1:5556', serial: '127.0.0.1:5556' })
        expect(parseArgs(['--start'])).toMatchObject({ start: true, portGiven: false })
    })
    it('counts the page as landed only when a NEW tab has its address', () => {
        const url = 'http://localhost:5327/algovrithm'
        const before = [{ id: 'a', type: 'page', url: 'http://127.0.0.1:4860/' }, { id: 'b', type: 'page', url }]
        expect(landedTab(before, before, url)).toBe(null)
        expect(landedTab(before, [...before, { id: 'c', type: 'page', url: `${url}?x=1` }], url)).toMatchObject({ id: 'c' })
        expect(landedTab(before, [...before, { id: 'd', type: 'other', url }], url)).toBe(null)
    })
    it('opens the wifi door only by cable and only when a restart closed it', () => {
        expect(needsWifiDoor('usb', '')).toBe(true)
        expect(needsWifiDoor('usb', '5555\n')).toBe(false)
        expect(needsWifiDoor('wifi', '')).toBe(false)
    })
    it('finds this folder in the di-dev registry, by path or by folder name', () => {
        const registry = { trees: { 'quest-dev': { path: '/nowhere/di.iiii-quest-dev', web: 5327 }, main: { path: '/x/di.iiii', web: 5173 } } }
        expect(devTreeFor(registry, '/nowhere/di.iiii-quest-dev')).toEqual({ tree: 'quest-dev', port: 5327 })
        expect(devTreeFor(registry, '/other/di.iiii-new')).toEqual({ tree: 'new', port: null })
        expect(devTreeFor(registry, '/other/something')).toBe(null)
    })
})
