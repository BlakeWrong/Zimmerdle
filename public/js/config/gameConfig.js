// Game Configuration
// This file contains all the configurable constants for Zimmerdle

// Game Settings
export const GAME_CONFIG = {
    // Start date for the game (when the first song was played)
    START_DATE: '2023-12-05',

    // Base URL for the game
    URL: 'https://www.zimmerdle.app',

    // Game branding
    NAME: 'Zimmerdle',
    ARTIST: 'Movie Score/Soundtrack',

    // Google Analytics tracking ID
    ANALYTICS_ID: 'G-GPSR1C0Q60',

    // Game feedback messages for different attempt counts
    // Index corresponds to attempt number (0 = failed, 1 = first try, etc.)
    FEEDBACK_MESSAGES: [
        'Unlucky!', // FAILED
        'A virtuoso performance!', // First try
        'An act of genius!', // Second try
        "You're a star!", // Third try
        'Great job!', // Fourth try
        'Nice work!', // Fifth try
        'Got it!', // Sixth try
    ]
};

// Audio Configuration
export const AUDIO_CONFIG = {
    // Time intervals for each guess attempt (in seconds)
    GUESS_INTERVALS: [1, 2, 4, 7, 11, 16], // Each guess reveals more of the song

    // Default volume level
    DEFAULT_VOLUME: 0.5,

    // Fade in/out duration (in milliseconds)
    FADE_DURATION: 1000,
};

// UI Configuration
export const UI_CONFIG = {
    // Maximum number of guesses allowed
    MAX_GUESSES: 6,

    // Theme colors (CSS custom properties)
    COLORS: {
        POSITIVE: '#1d7e05', // Submit button, correct answers
        NEGATIVE: '#ff0000', // Incorrect answers
        FOREGROUND: '#ffffff', // Text and accents
        MIDDLE_GROUND: '#444444', // Skip button, progress bar
        BACKGROUND: '#121212', // Page background
        LINE: '#888888', // Borders and lines
    }
};

// Development/Testing Configuration
export const DEV_CONFIG = {
    // Enable debug logging
    DEBUG_MODE: false,

    // Mock date for testing (null for normal operation)
    MOCK_DATE: null,
};