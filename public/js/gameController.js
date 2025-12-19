// Main Game Controller for Zimmerdle
// Orchestrates the game logic, UI updates, and user interactions

import { GAME_CONFIG, UI_CONFIG } from './config/gameConfig.js';
import { getTodaysGameState, addGuess, skipGuess, getGameStatistics } from './utils/gameState.js';
import { AudioManager } from './utils/audioManager.js';
import { formatDate, getCurrentDate } from './utils/dateUtils.js';

/**
 * Main Game Controller class
 */
export class GameController {
    constructor() {
        this.songs = null;
        this.gameState = null;
        this.audioManager = new AudioManager();
        this.ui = null;

        // Bind methods
        this.makeGuess = this.makeGuess.bind(this);
        this.skipGuess = this.skipGuess.bind(this);
        this.playCurrentLevel = this.playCurrentLevel.bind(this);
    }

    /**
     * Initialize the game with songs data
     * @param {Array} songs Array of song objects
     * @param {Object} uiController UI controller instance
     */
    async initialize(songs, uiController) {
        this.songs = songs;
        this.ui = uiController;

        try {
            // Get today's game state
            this.gameState = getTodaysGameState(songs);

            // Set up audio manager
            await this.setupAudio();

            // Update UI with current state
            this.updateUI();

            // Set up event listeners
            this.setupEventListeners();

            console.log('Game initialized successfully');
            console.log('Today\'s song:', this.gameState.currentSong.answer);

        } catch (error) {
            console.error('Failed to initialize game:', error);
            this.ui?.showError('Failed to load the game. Please refresh and try again.');
        }
    }

    /**
     * Set up the audio manager with today's song
     */
    async setupAudio() {
        const currentSong = this.gameState.currentSong;
        if (!currentSong?.url) {
            throw new Error('No song URL available');
        }

        // Create iframe for SoundCloud widget
        const iframe = document.getElementById('audio-player');
        if (!iframe) {
            throw new Error('Audio player iframe not found');
        }

        await this.audioManager.initializeWidget(currentSong.url, iframe);

        // Set up audio event callbacks
        this.audioManager.onPlaybackStarted(() => {
            this.ui?.updatePlayButton(true);
        });

        this.audioManager.onPlaybackPaused(() => {
            this.ui?.updatePlayButton(false);
        });

        this.audioManager.onPlaybackFinished(() => {
            this.ui?.updatePlayButton(false);
        });
    }

    /**
     * Set up event listeners for game interactions
     */
    setupEventListeners() {
        // Play button
        document.addEventListener('play-button-clicked', () => {
            this.playCurrentLevel();
        });

        // Submit guess
        document.addEventListener('submit-guess', (event) => {
            const guess = event.detail.guess;
            this.makeGuess(guess);
        });

        // Skip guess
        document.addEventListener('skip-guess', () => {
            this.skipCurrentGuess();
        });

        // Share results
        document.addEventListener('share-results', () => {
            this.shareResults();
        });
    }

    /**
     * Play audio for the current guess level
     */
    playCurrentLevel() {
        if (this.gameState.isCompleted) {
            // If game is completed, play the full track
            this.playFullTrack();
            return;
        }

        const currentLevel = this.gameState.currentGuessIndex;
        const trackUrl = this.gameState.currentSong.url;

        this.audioManager.playForGuessLevel(currentLevel, trackUrl);
    }

    /**
     * Play the full track (when game is completed)
     */
    playFullTrack() {
        const trackUrl = this.gameState.currentSong.url;
        this.audioManager.seekTo(this.audioManager.parseTimestamp(trackUrl));
        this.audioManager.play();
    }

    /**
     * Make a guess
     * @param {string} guess Player's guess
     */
    makeGuess(guess) {
        if (this.gameState.isCompleted) {
            console.log('Game already completed');
            return;
        }

        if (!guess || guess.trim() === '') {
            this.ui?.showMessage('Please enter a guess');
            return;
        }

        // Check if guess is correct
        const correctAnswer = this.gameState.currentSong.answer.toLowerCase();
        const playerGuess = guess.toLowerCase().trim();
        const isCorrect = this.isGuessCorrect(playerGuess, correctAnswer);

        // Update game state
        this.gameState = addGuess(this.gameState, guess, isCorrect);

        // Update UI
        this.updateUI();

        // Handle game completion
        if (this.gameState.isCompleted) {
            this.handleGameCompletion();
        }

        // Track analytics
        this.trackGuessEvent(guess, isCorrect);
    }

    /**
     * Skip the current guess
     */
    skipCurrentGuess() {
        if (this.gameState.isCompleted) {
            return;
        }

        // Update game state
        this.gameState = skipGuess(this.gameState);

        // Update UI
        this.updateUI();

        // Handle game completion
        if (this.gameState.isCompleted) {
            this.handleGameCompletion();
        }

        // Track analytics
        this.trackSkipEvent();
    }

    /**
     * Check if a guess is correct
     * @param {string} guess Player's guess
     * @param {string} answer Correct answer
     * @returns {boolean} True if guess is correct
     */
    isGuessCorrect(guess, answer) {
        // Normalize both strings for comparison
        const normalizedGuess = this.normalizeString(guess);
        const normalizedAnswer = this.normalizeString(answer);

        // Exact match
        if (normalizedGuess === normalizedAnswer) {
            return true;
        }

        // Check if guess contains the essential parts of the answer
        // (movie title, composer name, etc.)
        return this.isSubstantialMatch(normalizedGuess, normalizedAnswer);
    }

    /**
     * Normalize a string for comparison
     * @param {string} str String to normalize
     * @returns {string} Normalized string
     */
    normalizeString(str) {
        return str.toLowerCase()
                  .replace(/[^\w\s]/g, '') // Remove punctuation
                  .replace(/\s+/g, ' ') // Normalize whitespace
                  .trim();
    }

    /**
     * Check if there's a substantial match between guess and answer
     * @param {string} guess Normalized guess
     * @param {string} answer Normalized answer
     * @returns {boolean} True if substantial match
     */
    isSubstantialMatch(guess, answer) {
        // Split into words and check for significant overlap
        const guessWords = guess.split(' ').filter(word => word.length > 2);
        const answerWords = answer.split(' ').filter(word => word.length > 2);

        if (guessWords.length === 0 || answerWords.length === 0) {
            return false;
        }

        // Count matching words
        const matchingWords = guessWords.filter(word =>
            answerWords.some(answerWord =>
                answerWord.includes(word) || word.includes(answerWord)
            )
        );

        // Consider it a match if at least 50% of significant words match
        const matchRatio = matchingWords.length / Math.min(guessWords.length, answerWords.length);
        return matchRatio >= 0.5;
    }

    /**
     * Handle game completion
     */
    handleGameCompletion() {
        const message = this.gameState.isWon
            ? GAME_CONFIG.FEEDBACK_MESSAGES[this.gameState.guesses.filter(g => g !== '').length]
            : GAME_CONFIG.FEEDBACK_MESSAGES[0];

        this.ui?.showCompletionMessage(message, this.gameState);

        // Update statistics
        const stats = getGameStatistics();
        this.ui?.updateStatistics(stats);

        // Track completion event
        this.trackGameCompletionEvent();
    }

    /**
     * Update the UI with current game state
     */
    updateUI() {
        if (!this.ui) return;

        this.ui.updateGameBoard(this.gameState);
        this.ui.updateGuessInput(this.gameState);
        this.ui.updateProgressBar(this.gameState);

        if (this.gameState.isCompleted) {
            this.ui.showGameComplete(this.gameState);
        }
    }

    /**
     * Share game results
     */
    shareResults() {
        const result = this.generateShareText();

        if (navigator.share) {
            // Use native sharing if available
            navigator.share({
                title: `${GAME_CONFIG.NAME} - ${formatDate(getCurrentDate())}`,
                text: result,
                url: GAME_CONFIG.URL
            });
        } else {
            // Fallback to clipboard
            navigator.clipboard.writeText(result).then(() => {
                this.ui?.showMessage('Results copied to clipboard!');
            }).catch(() => {
                // Final fallback - show text in alert
                alert(result);
            });
        }
    }

    /**
     * Generate share text for results
     * @returns {string} Formatted share text
     */
    generateShareText() {
        const date = formatDate(getCurrentDate());
        const attempts = this.gameState.isWon
            ? this.gameState.guesses.filter(g => g !== '').length
            : 'X';

        let result = `${GAME_CONFIG.NAME} ${date}\n`;
        result += `${attempts}/${UI_CONFIG.MAX_GUESSES}\n\n`;

        // Add emoji representation of guesses
        this.gameState.guesses.forEach((guess, index) => {
            if (guess === '') {
                result += '⏭️'; // Skip
            } else if (index === this.gameState.guesses.length - 1 && this.gameState.isWon) {
                result += '🟢'; // Correct guess
            } else {
                result += '🔴'; // Wrong guess
            }
        });

        result += '\n\n' + GAME_CONFIG.URL;
        return result;
    }

    // Analytics methods
    trackGuessEvent(guess, isCorrect) {
        if (typeof gtag !== 'undefined') {
            gtag('event', 'guess', {
                correct: isCorrect,
                attempt_number: this.gameState.currentGuessIndex,
                song_id: this.gameState.currentSong.url
            });
        }
    }

    trackSkipEvent() {
        if (typeof gtag !== 'undefined') {
            gtag('event', 'skip', {
                attempt_number: this.gameState.currentGuessIndex,
                song_id: this.gameState.currentSong.url
            });
        }
    }

    trackGameCompletionEvent() {
        if (typeof gtag !== 'undefined') {
            gtag('event', 'game_complete', {
                won: this.gameState.isWon,
                attempts: this.gameState.guesses.filter(g => g !== '').length,
                song_id: this.gameState.currentSong.url
            });
        }
    }

    /**
     * Get current game state (for debugging)
     * @returns {Object} Current game state
     */
    getGameState() {
        return this.gameState;
    }

    /**
     * Cleanup resources
     */
    destroy() {
        this.audioManager.destroy();
        this.gameState = null;
        this.songs = null;
        this.ui = null;
    }
}