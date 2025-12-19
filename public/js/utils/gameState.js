// Game State Management for Zimmerdle
// Handles saving and loading game progress to/from localStorage

import { GAME_CONFIG, UI_CONFIG } from '../config/gameConfig.js';
import { getTodaysSongIndex } from './dateUtils.js';

/**
 * Game state structure:
 * {
 *   gameId: string,           // Unique identifier for today's game
 *   currentSong: object,      // Today's song data
 *   guesses: array,           // Array of guess strings
 *   isCompleted: boolean,     // Whether the game is finished
 *   isWon: boolean,          // Whether the player won
 *   currentGuessIndex: number // Which guess the player is on
 * }
 */

/**
 * Generate a unique game ID for today
 * @param {number} songIndex Today's song index
 * @returns {string} Unique game ID
 */
function generateGameId(songIndex) {
    const today = new Date();
    const dateString = today.toISOString().split('T')[0]; // YYYY-MM-DD format
    return `${GAME_CONFIG.NAME}-${dateString}-${songIndex}`;
}

/**
 * Get the storage key for game state
 * @param {string} gameId Game ID
 * @returns {string} Storage key
 */
function getStorageKey(gameId) {
    return `zimmerdle_game_${gameId}`;
}

/**
 * Initialize a new game state
 * @param {object} todaysSong Today's song data
 * @param {number} songIndex Song index
 * @returns {object} Initial game state
 */
export function createNewGameState(todaysSong, songIndex) {
    const gameId = generateGameId(songIndex);

    return {
        gameId,
        currentSong: todaysSong,
        guesses: [],
        isCompleted: false,
        isWon: false,
        currentGuessIndex: 0,
        startTime: Date.now(),
        lastPlayedTime: null
    };
}

/**
 * Save game state to localStorage
 * @param {object} gameState Game state to save
 */
export function saveGameState(gameState) {
    try {
        const storageKey = getStorageKey(gameState.gameId);
        localStorage.setItem(storageKey, JSON.stringify(gameState));

        // Also save a reference to the current game
        localStorage.setItem('zimmerdle_current_game', gameState.gameId);

        console.log('Game state saved successfully');
    } catch (error) {
        console.error('Failed to save game state:', error);
    }
}

/**
 * Load game state from localStorage
 * @param {string} gameId Game ID to load
 * @returns {object|null} Game state or null if not found
 */
export function loadGameState(gameId) {
    try {
        const storageKey = getStorageKey(gameId);
        const savedState = localStorage.getItem(storageKey);

        if (savedState) {
            return JSON.parse(savedState);
        }
        return null;
    } catch (error) {
        console.error('Failed to load game state:', error);
        return null;
    }
}

/**
 * Get or create today's game state
 * @param {array} songs Array of all songs
 * @returns {object} Today's game state
 */
export function getTodaysGameState(songs) {
    const songIndex = getTodaysSongIndex(songs.length);
    const todaysSong = songs[songIndex];
    const gameId = generateGameId(songIndex);

    // Try to load existing state
    let gameState = loadGameState(gameId);

    // If no saved state exists, create a new one
    if (!gameState) {
        gameState = createNewGameState(todaysSong, songIndex);
        saveGameState(gameState);
    }

    return gameState;
}

/**
 * Add a guess to the game state
 * @param {object} gameState Current game state
 * @param {string} guess The player's guess
 * @param {boolean} isCorrect Whether the guess was correct
 * @returns {object} Updated game state
 */
export function addGuess(gameState, guess, isCorrect) {
    const updatedState = { ...gameState };

    updatedState.guesses.push(guess);
    updatedState.currentGuessIndex = updatedState.guesses.length;

    // Check if game is completed
    if (isCorrect) {
        updatedState.isCompleted = true;
        updatedState.isWon = true;
        updatedState.completedTime = Date.now();
    } else if (updatedState.guesses.length >= UI_CONFIG.MAX_GUESSES) {
        updatedState.isCompleted = true;
        updatedState.isWon = false;
        updatedState.completedTime = Date.now();
    }

    saveGameState(updatedState);
    return updatedState;
}

/**
 * Mark that the player skipped a guess
 * @param {object} gameState Current game state
 * @returns {object} Updated game state
 */
export function skipGuess(gameState) {
    const updatedState = { ...gameState };

    updatedState.guesses.push(''); // Empty string indicates a skip
    updatedState.currentGuessIndex = updatedState.guesses.length;

    // Check if game is completed (all skips)
    if (updatedState.guesses.length >= UI_CONFIG.MAX_GUESSES) {
        updatedState.isCompleted = true;
        updatedState.isWon = false;
        updatedState.completedTime = Date.now();
    }

    saveGameState(updatedState);
    return updatedState;
}

/**
 * Get game statistics
 * @returns {object} Game statistics
 */
export function getGameStatistics() {
    // This would typically aggregate data from multiple game sessions
    // For now, we'll return basic stats
    const allKeys = Object.keys(localStorage).filter(key =>
        key.startsWith('zimmerdle_game_')
    );

    let gamesPlayed = 0;
    let gamesWon = 0;
    let totalGuesses = 0;

    allKeys.forEach(key => {
        try {
            const gameData = JSON.parse(localStorage.getItem(key));
            if (gameData.isCompleted) {
                gamesPlayed++;
                if (gameData.isWon) {
                    gamesWon++;
                    totalGuesses += gameData.guesses.filter(g => g !== '').length;
                }
            }
        } catch (error) {
            console.error('Error parsing game data:', error);
        }
    });

    const winRate = gamesPlayed > 0 ? (gamesWon / gamesPlayed) * 100 : 0;
    const avgGuesses = gamesWon > 0 ? totalGuesses / gamesWon : 0;

    return {
        gamesPlayed,
        gamesWon,
        winRate: Math.round(winRate),
        averageGuesses: Math.round(avgGuesses * 10) / 10
    };
}

/**
 * Clear old game data (keep only recent games)
 * @param {number} daysToKeep Number of days worth of data to keep
 */
export function cleanupOldGameData(daysToKeep = 30) {
    const cutoffTime = Date.now() - (daysToKeep * 24 * 60 * 60 * 1000);

    Object.keys(localStorage).forEach(key => {
        if (key.startsWith('zimmerdle_game_')) {
            try {
                const gameData = JSON.parse(localStorage.getItem(key));
                if (gameData.startTime < cutoffTime) {
                    localStorage.removeItem(key);
                }
            } catch (error) {
                // If we can't parse it, it's probably corrupted, so remove it
                localStorage.removeItem(key);
            }
        }
    });
}