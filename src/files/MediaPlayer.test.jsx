// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MediaPlayer from './MediaPlayer.jsx'

afterEach(cleanup)

describe('MediaPlayer — our own bar, never the browser pill', () => {
    it('sound: no native controls; Play, a seek line and the time', () => {
        const { container } = render(<MediaPlayer kind="sound" src="/a.mp3" name="tone.mp3" />)
        const audio = container.querySelector('audio')
        expect(audio.hasAttribute('controls')).toBe(false)
        expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
        expect(screen.getByRole('slider', { name: 'Position' })).toBeTruthy()
        expect(screen.getByText('0:00 / 0:00')).toBeTruthy()
        expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull()
    })

    it('video: plays on Play and offers full screen', () => {
        const { container } = render(<MediaPlayer kind="video" src="/a.mp4" name="clip.mp4" />)
        const video = container.querySelector('video')
        expect(video.hasAttribute('controls')).toBe(false)
        const play = vi.fn(() => Promise.resolve())
        Object.defineProperty(video, 'paused', { value: true, configurable: true })
        video.play = play
        fireEvent.click(screen.getByRole('button', { name: 'Play' }))
        expect(play).toHaveBeenCalled()
        expect(screen.getByRole('button', { name: 'Full screen' })).toBeTruthy()
    })
})
