/**
 * Zimmerdle - Main Application Entry Point
 * A Wordle-like game for Hans Zimmer movie soundtracks
 */

// Import configuration and utilities
import { GAME_CONFIG, AUDIO_CONFIG, UI_CONFIG } from './config/gameConfig.js';
import { getTodaysGameState, addGuess, skipGuess } from './utils/gameState.js';
import { getTodaysSongIndex, getCurrentDate, formatDate } from './utils/dateUtils.js';
import { AudioManager } from './utils/audioManager.js';

/**
 * Main Zimmerdle Application Class
 */
class ZimmerdleApp {
    constructor() {
        this.gameState = null;
        this.audioManager = new AudioManager();
        this.currentSong = null;
        this.guessCount = 0;
        this.isGameComplete = false;

        // UI Elements (will be populated after DOM loads)
        this.elements = {};

        // Bind methods to preserve context
        this.handleGuessSubmit = this.handleGuessSubmit.bind(this);
        this.handleSkipGuess = this.handleSkipGuess.bind(this);
        this.handlePlayAudio = this.handlePlayAudio.bind(this);
        this.handleShare = this.handleShare.bind(this);
    }

    /**
     * Initialize the application
     */
    async init() {
        try {
            console.log('Initializing Zimmerdle...');

            // Wait for DOM to be ready
            if (document.readyState === 'loading') {
                await new Promise(resolve => {
                    document.addEventListener('DOMContentLoaded', resolve);
                });
            }

            // Initialize game state
            this.initGameState();

            // Set up UI
            this.initUI();

            // Set up audio
            await this.initAudio();

            // Set up event listeners
            this.initEventListeners();

            // Update UI with current state
            this.updateUI();

            console.log('Zimmerdle initialized successfully!');

        } catch (error) {
            console.error('Failed to initialize Zimmerdle:', error);
            this.showErrorMessage('Failed to load the game. Please refresh and try again.');
        }
    }

    /**
     * Initialize game state
     */
    initGameState() {
        // Get today's song
        const songIndex = getTodaysSongIndex(window.songs.length);
        this.currentSong = window.songs[songIndex];

        // Load or create game state
        const gameId = this.generateGameId(songIndex);
        this.gameState = this.loadGameState(gameId) || this.createNewGameState(gameId);

        console.log(`Today's song: ${this.currentSong.answer}`);
    }

    /**
     * Generate a unique game ID for today
     */
    generateGameId(songIndex) {
        const today = getCurrentDate();
        const dateString = today.toISOString().split('T')[0];
        return `zimmerdle-${dateString}-${songIndex}`;
    }

    /**
     * Create a new game state
     */
    createNewGameState(gameId) {
        return {
            gameId,
            song: this.currentSong,
            guesses: [],
            isComplete: false,
            isWon: false,
            startTime: Date.now(),
            currentLevel: 0 // Which audio segment (0-5)
        };
    }

    /**
     * Load game state from localStorage
     */
    loadGameState(gameId) {
        try {
            const saved = localStorage.getItem(`zimmerdle_${gameId}`);
            return saved ? JSON.parse(saved) : null;
        } catch (error) {
            console.error('Error loading game state:', error);
            return null;
        }
    }

    /**
     * Save game state to localStorage
     */
    saveGameState() {
        try {
            localStorage.setItem(`zimmerdle_${this.gameState.gameId}`, JSON.stringify(this.gameState));
        } catch (error) {
            console.error('Error saving game state:', error);
        }
    }

    /**
     * Initialize UI elements
     */
    initUI() {
        // Cache DOM elements
        this.elements = {
            gameBoard: document.getElementById('game-board'),
            guessInput: document.getElementById('guess-input'),
            submitButton: document.getElementById('submit-guess'),
            skipButton: document.getElementById('skip-guess'),
            playButton: document.getElementById('play-button'),
            progressBar: document.getElementById('progress-bar'),
            shareButton: document.getElementById('share-button'),
            helpButton: document.getElementById('help-button'),
            statsButton: document.getElementById('stats-button'),
            messageArea: document.getElementById('message-area'),
            audioPlayer: document.getElementById('audio-player')
        };

        // Create UI if elements don't exist
        this.createUI();
    }

    /**
     * Create the main UI structure
     */
    createUI() {
        const app = document.body;

        app.innerHTML = `
            <div class="zimmerdle-container max-w-screen-sm mx-auto p-6">
                <!-- Header -->
                <header class="text-center mb-6">
                    <h1 class="text-3xl font-bold font-serif text-custom-fg mb-2">
                        ${GAME_CONFIG.NAME}
                    </h1>
                    <p class="text-custom-mg text-sm">
                        Guess the ${GAME_CONFIG.ARTIST} in as few tries as possible
                    </p>
                    <p class="text-custom-line text-xs mt-1">
                        ${formatDate(getCurrentDate())}
                    </p>
                </header>

                <!-- Audio Player -->
                <div class="audio-section mb-6 text-center">
                    <button id="play-button" class="play-btn bg-custom-positive text-white p-3 rounded-lg mb-4 flex items-center justify-center mx-auto">
                        <span class="play-icon">▶</span>
                        <span class="play-text ml-2">Play</span>
                    </button>

                    <div id="progress-bar" class="progress-container w-full bg-custom-mg h-2 rounded mb-2">
                        <div class="progress-fill bg-custom-positive h-full rounded" style="width: 0%"></div>
                    </div>

                    <p class="text-xs text-custom-line">
                        <span id="current-time">0:00</span> / <span id="max-time">0:16</span>
                    </p>

                    <!-- Hidden SoundCloud iframe -->
                    <iframe id="audio-player" style="display: none;" width="100%" height="166" scrolling="no" frameborder="no" allow="autoplay" src=""></iframe>
                </div>

                <!-- Game Board -->
                <div id="game-board" class="game-board mb-6">
                    <!-- Guess rows will be populated here -->
                </div>

                <!-- Input Section -->
                <div class="input-section mb-6" id="input-section">
                    <div class="flex gap-2">
                        <input
                            type="text"
                            id="guess-input"
                            placeholder="Enter your guess..."
                            class="flex-1 p-3 rounded border border-custom-line bg-custom-bg text-custom-fg"
                            maxlength="100"
                        />
                        <button
                            id="submit-guess"
                            class="bg-custom-positive text-white px-4 py-3 rounded font-semibold"
                        >
                            Submit
                        </button>
                    </div>
                    <button
                        id="skip-guess"
                        class="w-full mt-2 bg-custom-mg text-custom-fg px-4 py-2 rounded"
                    >
                        Skip (+${AUDIO_CONFIG.GUESS_INTERVALS[1]}s)
                    </button>
                </div>

                <!-- Message Area -->
                <div id="message-area" class="message-area text-center mb-4">
                    <!-- Messages will appear here -->
                </div>

                <!-- Action Buttons -->
                <div class="action-buttons flex justify-center gap-4 mb-6">
                    <button id="help-button" class="text-custom-fg border border-custom-line px-4 py-2 rounded">
                        How to Play
                    </button>
                    <button id="stats-button" class="text-custom-fg border border-custom-line px-4 py-2 rounded">
                        Statistics
                    </button>
                    <button id="share-button" class="bg-custom-positive text-white px-4 py-2 rounded" style="display: none;">
                        Share Results
                    </button>
                </div>

                <!-- Footer -->
                <footer class="text-center text-xs text-custom-line">
                    <p>A game about Hans Zimmer soundtracks</p>
                    <p class="mt-2">
                        <a href="https://ko-fi.com/zimmerdle" target="_blank" class="text-custom-fg">
                            Support the game ☕
                        </a>
                    </p>
                </footer>
            </div>

            <!-- Modals will be inserted here -->
            <div id="modal-container"></div>
        `;

        // Re-cache elements after creating UI
        this.initUI();
    }

    /**
     * Initialize audio player
     */
    async initAudio() {
        if (!this.currentSong?.url) {
            throw new Error('No song URL available');
        }

        // Set up SoundCloud iframe
        const iframe = this.elements.audioPlayer;
        iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(this.currentSong.url)}&color=%23ff5500&auto_play=false&hide_related=false&show_comments=true&show_user=true&show_reposts=false&show_teaser=true&visual=true`;

        // Initialize audio manager
        await this.audioManager.initializeWidget(this.currentSong.url, iframe);
    }

    /**
     * Initialize event listeners
     */
    initEventListeners() {
        // Play button
        this.elements.playButton?.addEventListener('click', this.handlePlayAudio);

        // Guess submission
        this.elements.submitButton?.addEventListener('click', this.handleGuessSubmit);
        this.elements.guessInput?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.handleGuessSubmit();
            }
        });

        // Skip button
        this.elements.skipButton?.addEventListener('click', this.handleSkipGuess);

        // Share button
        this.elements.shareButton?.addEventListener('click', this.handleShare);

        // Help button
        this.elements.helpButton?.addEventListener('click', () => {
            this.showHelpModal();
        });

        // Stats button
        this.elements.statsButton?.addEventListener('click', () => {
            this.showStatsModal();
        });
    }

    /**
     * Handle audio play button click
     */
    handlePlayAudio() {
        if (this.isGameComplete) {
            // Play full track
            this.playFullTrack();
        } else {
            // Play current level segment
            this.playCurrentLevel();
        }
    }

    /**
     * Play audio for current guess level
     */
    playCurrentLevel() {
        const level = this.gameState.currentLevel;
        const duration = AUDIO_CONFIG.GUESS_INTERVALS[level];

        this.audioManager.playForGuessLevel(level, this.currentSong.url);
        this.updatePlayButton(true);

        // Update progress bar
        setTimeout(() => {
            this.updatePlayButton(false);
        }, duration * 1000);
    }

    /**
     * Play full track (when game is complete)
     */
    playFullTrack() {
        this.audioManager.play();
        this.updatePlayButton(true);
    }

    /**
     * Handle guess submission
     */
    handleGuessSubmit() {
        if (this.isGameComplete) return;

        const guess = this.elements.guessInput.value.trim();
        if (!guess) {
            this.showMessage('Please enter a guess', 'error');
            return;
        }

        const isCorrect = this.checkGuess(guess);

        // Add guess to state
        this.gameState.guesses.push({
            text: guess,
            correct: isCorrect,
            level: this.gameState.currentLevel
        });

        // Update game state
        if (isCorrect) {
            this.gameState.isComplete = true;
            this.gameState.isWon = true;
            this.isGameComplete = true;
        } else if (this.gameState.guesses.length >= UI_CONFIG.MAX_GUESSES) {
            this.gameState.isComplete = true;
            this.gameState.isWon = false;
            this.isGameComplete = true;
        } else {
            // Move to next level
            this.gameState.currentLevel = Math.min(
                this.gameState.currentLevel + 1,
                AUDIO_CONFIG.GUESS_INTERVALS.length - 1
            );
        }

        // Save state and update UI
        this.saveGameState();
        this.updateUI();

        // Clear input
        this.elements.guessInput.value = '';

        // Handle game completion
        if (this.isGameComplete) {
            this.handleGameComplete();
        }
    }

    /**
     * Handle skip guess
     */
    handleSkipGuess() {
        if (this.isGameComplete) return;

        // Add skip to state
        this.gameState.guesses.push({
            text: '',
            correct: false,
            level: this.gameState.currentLevel,
            skipped: true
        });

        // Update game state
        if (this.gameState.guesses.length >= UI_CONFIG.MAX_GUESSES) {
            this.gameState.isComplete = true;
            this.gameState.isWon = false;
            this.isGameComplete = true;
        } else {
            // Move to next level
            this.gameState.currentLevel = Math.min(
                this.gameState.currentLevel + 1,
                AUDIO_CONFIG.GUESS_INTERVALS.length - 1
            );
        }

        // Save state and update UI
        this.saveGameState();
        this.updateUI();

        // Handle game completion
        if (this.isGameComplete) {
            this.handleGameComplete();
        }
    }

    /**
     * Check if guess is correct
     */
    checkGuess(guess) {
        const normalizedGuess = this.normalizeString(guess);
        const normalizedAnswer = this.normalizeString(this.currentSong.answer);

        // Exact match
        if (normalizedGuess === normalizedAnswer) {
            return true;
        }

        // Check for substantial match (movie title, composer, etc.)
        return this.isSubstantialMatch(normalizedGuess, normalizedAnswer);
    }

    /**
     * Normalize string for comparison
     */
    normalizeString(str) {
        return str.toLowerCase()
                  .replace(/[^\w\s]/g, '')
                  .replace(/\s+/g, ' ')
                  .trim();
    }

    /**
     * Check for substantial match between strings
     */
    isSubstantialMatch(guess, answer) {
        const guessWords = guess.split(' ').filter(word => word.length > 2);
        const answerWords = answer.split(' ').filter(word => word.length > 2);

        if (guessWords.length === 0 || answerWords.length === 0) {
            return false;
        }

        const matchingWords = guessWords.filter(word =>
            answerWords.some(answerWord =>
                answerWord.includes(word) || word.includes(answerWord)
            )
        );

        return matchingWords.length / Math.min(guessWords.length, answerWords.length) >= 0.5;
    }

    /**
     * Handle game completion
     */
    handleGameComplete() {
        const messageIndex = this.gameState.isWon ?
            this.gameState.guesses.filter(g => !g.skipped).length :
            0;

        const message = GAME_CONFIG.FEEDBACK_MESSAGES[messageIndex];
        this.showMessage(message, this.gameState.isWon ? 'success' : 'info');

        // Show correct answer
        this.showCorrectAnswer();

        // Show share button
        this.elements.shareButton.style.display = 'block';

        // Hide input section
        this.elements.inputSection?.style.setProperty('display', 'none');
    }

    /**
     * Update UI based on current state
     */
    updateUI() {
        this.updateGameBoard();
        this.updateProgressBar();
        this.updateSkipButton();
    }

    /**
     * Update game board with guesses
     */
    updateGameBoard() {
        if (!this.elements.gameBoard) return;

        let html = '';

        // Show completed guesses
        this.gameState.guesses.forEach((guess, index) => {
            const className = guess.correct ? 'guess-correct' :
                             guess.skipped ? 'guess-skipped' : 'guess-incorrect';

            const text = guess.skipped ? 'Skipped' : guess.text;
            const icon = guess.correct ? '✓' : guess.skipped ? '⏭️' : '✗';

            html += `
                <div class="guess-row ${className} flex items-center p-3 mb-2 rounded border border-custom-line">
                    <span class="guess-icon mr-3">${icon}</span>
                    <span class="guess-text flex-1">${text}</span>
                    <span class="guess-time text-xs text-custom-line">${AUDIO_CONFIG.GUESS_INTERVALS[guess.level]}s</span>
                </div>
            `;
        });

        // Show remaining empty rows
        const remaining = UI_CONFIG.MAX_GUESSES - this.gameState.guesses.length;
        for (let i = 0; i < remaining; i++) {
            const nextLevel = Math.min(
                this.gameState.currentLevel + i,
                AUDIO_CONFIG.GUESS_INTERVALS.length - 1
            );

            html += `
                <div class="guess-row guess-empty flex items-center p-3 mb-2 rounded border border-custom-line opacity-50">
                    <span class="guess-icon mr-3">?</span>
                    <span class="guess-text flex-1">???</span>
                    <span class="guess-time text-xs text-custom-line">${AUDIO_CONFIG.GUESS_INTERVALS[nextLevel]}s</span>
                </div>
            `;
        }

        this.elements.gameBoard.innerHTML = html;
    }

    /**
     * Update progress bar
     */
    updateProgressBar() {
        const progress = (this.gameState.guesses.length / UI_CONFIG.MAX_GUESSES) * 100;
        const progressFill = this.elements.progressBar?.querySelector('.progress-fill');
        if (progressFill) {
            progressFill.style.width = `${progress}%`;
        }
    }

    /**
     * Update skip button text
     */
    updateSkipButton() {
        if (this.elements.skipButton && !this.isGameComplete) {
            const nextLevel = Math.min(
                this.gameState.currentLevel + 1,
                AUDIO_CONFIG.GUESS_INTERVALS.length - 1
            );
            const nextDuration = AUDIO_CONFIG.GUESS_INTERVALS[nextLevel];
            this.elements.skipButton.textContent = `Skip (+${nextDuration}s)`;
        }
    }

    /**
     * Update play button state
     */
    updatePlayButton(isPlaying) {
        if (!this.elements.playButton) return;

        const icon = this.elements.playButton.querySelector('.play-icon');
        const text = this.elements.playButton.querySelector('.play-text');

        if (isPlaying) {
            icon.textContent = '⏸';
            text.textContent = 'Playing...';
            this.elements.playButton.disabled = true;
        } else {
            icon.textContent = '▶';
            text.textContent = 'Play';
            this.elements.playButton.disabled = false;
        }
    }

    /**
     * Show correct answer
     */
    showCorrectAnswer() {
        const answerHtml = `
            <div class="correct-answer bg-custom-highlight p-4 rounded mb-4 text-center">
                <h3 class="text-lg font-semibold text-custom-fg mb-2">The Answer:</h3>
                <p class="text-custom-fg text-lg">${this.currentSong.answer}</p>
                <a href="${this.currentSong.url}" target="_blank" class="text-custom-positive text-sm mt-2 inline-block">
                    Listen on SoundCloud →
                </a>
            </div>
        `;

        this.elements.messageArea.innerHTML = answerHtml;
    }

    /**
     * Show message to user
     */
    showMessage(message, type = 'info') {
        const className = {
            success: 'text-custom-positive',
            error: 'text-custom-negative',
            info: 'text-custom-fg'
        }[type];

        this.elements.messageArea.innerHTML = `
            <div class="message ${className} p-2 rounded">
                ${message}
            </div>
        `;

        // Auto-hide after 3 seconds for non-persistent messages
        if (type === 'error') {
            setTimeout(() => {
                if (this.elements.messageArea.innerHTML.includes(message)) {
                    this.elements.messageArea.innerHTML = '';
                }
            }, 3000);
        }
    }

    /**
     * Show error message
     */
    showErrorMessage(message) {
        this.showMessage(message, 'error');
    }

    /**
     * Handle share results
     */
    handleShare() {
        const shareText = this.generateShareText();

        if (navigator.share) {
            navigator.share({
                title: `${GAME_CONFIG.NAME} - ${formatDate(getCurrentDate())}`,
                text: shareText,
                url: GAME_CONFIG.URL
            });
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(shareText).then(() => {
                this.showMessage('Results copied to clipboard!', 'success');
            });
        } else {
            // Fallback
            prompt('Copy your results:', shareText);
        }
    }

    /**
     * Generate share text
     */
    generateShareText() {
        const date = formatDate(getCurrentDate());
        const attempts = this.gameState.isWon ?
            this.gameState.guesses.filter(g => !g.skipped).length : 'X';

        let text = `${GAME_CONFIG.NAME} ${date}\n${attempts}/${UI_CONFIG.MAX_GUESSES}\n\n`;

        // Add emoji representation
        this.gameState.guesses.forEach((guess, index) => {
            if (guess.skipped) {
                text += '⏭️';
            } else if (guess.correct) {
                text += '🟢';
            } else {
                text += '🔴';
            }
        });

        text += `\n\n${GAME_CONFIG.URL}`;
        return text;
    }

    /**
     * Show help modal
     */
    showHelpModal() {
        // Implementation would show help modal
        alert('Help: Listen to the audio clip and guess the movie soundtrack. Each wrong guess reveals more of the song!');
    }

    /**
     * Show stats modal
     */
    showStatsModal() {
        // Implementation would show stats modal
        alert('Statistics feature coming soon!');
    }
}

// Initialize the app when the page loads
const zimmerdleApp = new ZimmerdleApp();

// Start the app
zimmerdleApp.init().catch(error => {
    console.error('Failed to start Zimmerdle:', error);
});

// Export for global access
window.ZimmerdleApp = ZimmerdleApp;
window.zimmerdle = zimmerdleApp;