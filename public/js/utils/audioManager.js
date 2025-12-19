// Audio Management for Zimmerdle
// Handles SoundCloud audio playback, timing, and controls

import { AUDIO_CONFIG } from '../config/gameConfig.js';

/**
 * Audio Manager class for handling game audio
 */
export class AudioManager {
    constructor() {
        this.widget = null;
        this.currentSong = null;
        this.isPlaying = false;
        this.currentGuessLevel = 0;
        this.volume = AUDIO_CONFIG.DEFAULT_VOLUME;

        // Bind methods to preserve 'this' context
        this.play = this.play.bind(this);
        this.pause = this.pause.bind(this);
        this.stop = this.stop.bind(this);
    }

    /**
     * Initialize the SoundCloud widget
     * @param {string} trackUrl SoundCloud track URL
     * @param {HTMLElement} iframeElement Iframe element for the widget
     * @returns {Promise} Promise that resolves when widget is ready
     */
    async initializeWidget(trackUrl, iframeElement) {
        return new Promise((resolve, reject) => {
            try {
                // Create SoundCloud widget
                this.widget = SC.Widget(iframeElement);

                // Load the track
                this.widget.load(trackUrl, {
                    auto_play: false,
                    buying: false,
                    sharing: false,
                    download: false,
                    show_artwork: false,
                    show_playcount: false,
                    show_user: false,
                    start_track: 0,
                    single_active: true
                });

                // Set up event listeners
                this.widget.bind(SC.Widget.Events.READY, () => {
                    this.widget.setVolume(this.volume * 100);
                    resolve();
                });

                this.widget.bind(SC.Widget.Events.FINISH, () => {
                    this.isPlaying = false;
                    this.onPlaybackFinished?.();
                });

                this.widget.bind(SC.Widget.Events.PAUSE, () => {
                    this.isPlaying = false;
                    this.onPlaybackPaused?.();
                });

                this.widget.bind(SC.Widget.Events.PLAY, () => {
                    this.isPlaying = true;
                    this.onPlaybackStarted?.();
                });

                this.widget.bind(SC.Widget.Events.ERROR, (error) => {
                    console.error('SoundCloud widget error:', error);
                    reject(error);
                });

            } catch (error) {
                console.error('Failed to initialize audio widget:', error);
                reject(error);
            }
        });
    }

    /**
     * Parse timestamp from URL (e.g., #t=30 means start at 30 seconds)
     * @param {string} url SoundCloud URL with timestamp
     * @returns {number} Start time in milliseconds
     */
    parseTimestamp(url) {
        const match = url.match(/#t=(\d+)/);
        return match ? parseInt(match[1]) * 1000 : 0;
    }

    /**
     * Play audio for a specific guess level
     * @param {number} guessLevel Which guess attempt (0-based)
     * @param {string} trackUrl SoundCloud track URL
     */
    async playForGuessLevel(guessLevel, trackUrl) {
        if (!this.widget) {
            console.error('Audio widget not initialized');
            return;
        }

        this.currentGuessLevel = guessLevel;

        // Calculate playback duration based on guess level
        const duration = AUDIO_CONFIG.GUESS_INTERVALS[guessLevel] * 1000; // Convert to milliseconds
        const startTime = this.parseTimestamp(trackUrl);

        try {
            // Seek to start position
            await this.seekTo(startTime);

            // Start playback
            this.widget.play();

            // Stop after the allowed duration
            setTimeout(() => {
                this.pause();
            }, duration);

        } catch (error) {
            console.error('Error during playback:', error);
        }
    }

    /**
     * Seek to a specific position in the track
     * @param {number} position Position in milliseconds
     * @returns {Promise}
     */
    seekTo(position) {
        return new Promise((resolve) => {
            this.widget.seekTo(position);
            // SoundCloud API doesn't provide a callback for seek completion
            // so we wait a short time to ensure the seek is complete
            setTimeout(resolve, 100);
        });
    }

    /**
     * Play the current track
     */
    play() {
        if (this.widget) {
            this.widget.play();
        }
    }

    /**
     * Pause the current track
     */
    pause() {
        if (this.widget) {
            this.widget.pause();
        }
    }

    /**
     * Stop playback and reset position
     */
    stop() {
        if (this.widget) {
            this.widget.pause();
            this.widget.seekTo(0);
        }
        this.isPlaying = false;
    }

    /**
     * Set playback volume
     * @param {number} volume Volume level (0.0 to 1.0)
     */
    setVolume(volume) {
        this.volume = Math.max(0, Math.min(1, volume));
        if (this.widget) {
            this.widget.setVolume(this.volume * 100);
        }
    }

    /**
     * Get current playback position
     * @returns {Promise<number>} Current position in milliseconds
     */
    async getCurrentPosition() {
        if (!this.widget) return 0;

        return new Promise((resolve) => {
            this.widget.getPosition((position) => {
                resolve(position);
            });
        });
    }

    /**
     * Get track duration
     * @returns {Promise<number>} Track duration in milliseconds
     */
    async getDuration() {
        if (!this.widget) return 0;

        return new Promise((resolve) => {
            this.widget.getDuration((duration) => {
                resolve(duration);
            });
        });
    }

    /**
     * Check if audio is currently playing
     * @returns {boolean}
     */
    getIsPlaying() {
        return this.isPlaying;
    }

    /**
     * Set callback for when playback starts
     * @param {Function} callback
     */
    onPlaybackStarted(callback) {
        this.onPlaybackStarted = callback;
    }

    /**
     * Set callback for when playback is paused
     * @param {Function} callback
     */
    onPlaybackPaused(callback) {
        this.onPlaybackPaused = callback;
    }

    /**
     * Set callback for when playback finishes
     * @param {Function} callback
     */
    onPlaybackFinished(callback) {
        this.onPlaybackFinished = callback;
    }

    /**
     * Cleanup resources
     */
    destroy() {
        if (this.widget) {
            this.stop();
            this.widget = null;
        }
        this.currentSong = null;
    }
}

// Utility functions for audio-related operations

/**
 * Format time in seconds to MM:SS format
 * @param {number} seconds Time in seconds
 * @returns {string} Formatted time string
 */
export function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}

/**
 * Extract track ID from SoundCloud URL
 * @param {string} url SoundCloud URL
 * @returns {string|null} Track ID or null if not found
 */
export function extractTrackId(url) {
    const match = url.match(/soundcloud\.com\/[^\/]+\/([^\/\?]+)/);
    return match ? match[1] : null;
}

/**
 * Check if SoundCloud API is available
 * @returns {boolean} True if SoundCloud API is loaded
 */
export function isSoundCloudAPIReady() {
    return typeof window.SC !== 'undefined' && window.SC.Widget;
}