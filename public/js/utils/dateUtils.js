// Date Utilities for Zimmerdle
// Handles date calculations for determining which song to play each day

import { GAME_CONFIG } from '../config/gameConfig.js';

/**
 * Get the current date, with optional mocking for testing
 * @returns {Date} Current date or mocked date
 */
export function getCurrentDate() {
    const mockedDate = localStorage.getItem('mockedDate');
    if (mockedDate) {
        console.log(`Using mocked date: ${mockedDate}`);
        return new Date(mockedDate);
    }
    return new Date();
}

/**
 * Calculate the number of days since the game started
 * @returns {number} Days since start date
 */
export function getDaysSinceStart() {
    const today = getCurrentDate();
    const startDate = new Date(GAME_CONFIG.START_DATE);

    // Reset time to midnight for accurate day calculation
    today.setHours(0, 0, 0, 0);
    startDate.setHours(0, 0, 0, 0);

    const timeDiff = today.getTime() - startDate.getTime();
    const daysDiff = Math.floor(timeDiff / (1000 * 60 * 60 * 24));

    return daysDiff;
}

/**
 * Get today's song index (wraps around if we've exceeded the song list)
 * @param {number} totalSongs Total number of songs available
 * @returns {number} Index of today's song
 */
export function getTodaysSongIndex(totalSongs) {
    const daysSinceStart = getDaysSinceStart();
    return daysSinceStart % totalSongs;
}

/**
 * Format a date for display
 * @param {Date} date Date to format
 * @returns {string} Formatted date string
 */
export function formatDate(date) {
    return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

/**
 * Get the date for a specific song index
 * @param {number} songIndex Index of the song
 * @returns {Date} Date when this song was/will be played
 */
export function getDateForSongIndex(songIndex) {
    const startDate = new Date(GAME_CONFIG.START_DATE);
    const targetDate = new Date(startDate);
    targetDate.setDate(startDate.getDate() + songIndex);
    return targetDate;
}

// Development utilities
export const devUtils = {
    /**
     * Set a mock date for testing
     * @param {string} dateString Date in YYYY-MM-DD format
     */
    setMockDate(dateString) {
        localStorage.setItem('mockedDate', dateString);
        console.log(`Mock date set to: ${dateString}`);
        console.log('Reload the page to apply changes.');
    },

    /**
     * Clear the mock date and return to real date
     */
    clearMockDate() {
        localStorage.removeItem('mockedDate');
        console.log('Mock date cleared. Reload the page to apply changes.');
    },

    /**
     * Get info about current date state
     */
    getDateInfo() {
        const isMocked = localStorage.getItem('mockedDate') !== null;
        const currentDate = getCurrentDate();
        const daysSinceStart = getDaysSinceStart();

        return {
            isMocked,
            currentDate: formatDate(currentDate),
            daysSinceStart,
            startDate: GAME_CONFIG.START_DATE
        };
    }
};