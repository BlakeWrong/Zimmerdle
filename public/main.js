/**
 * Zimmerdle - Clean Main Application File
 * A Hans Zimmer soundtrack guessing game (Heardle-style)
 *
 * This file replaces the original minified main.js with clean, readable code
 */

// ===== GAME CONFIGURATION =====
const GAME_CONFIG = {
    // Basic game settings
    START_DATE: '2023-12-05',
    URL: 'https://www.zimmerdle.app',
    NAME: 'Zimmerdle',
    ARTIST: 'Movie Score/Soundtrack',
    ANALYTICS_ID: 'G-GPSR1C0Q60',

    // Feedback messages for different attempt numbers
    FEEDBACK_MESSAGES: [
        'Unlucky!',              // Failed (0)
        'A virtuoso performance!', // 1 guess
        'An act of genius!',     // 2 guesses
        "You're a star!",        // 3 guesses
        'What a pro!',           // 4 guesses
        "You're a winner!",      // 5 guesses
        'Good result!'           // 6 guesses
    ],

    // Audio timing for each guess level (in seconds)
    GUESS_INTERVALS: [1, 2, 4, 7, 11, 16],

    // Maximum number of guesses allowed
    MAX_GUESSES: 6
};

// ===== UTILITY FUNCTIONS =====

/**
 * Get current date with optional mocking for testing
 */
function getCurrentDate() {
    const mockedDate = localStorage.getItem('mockedDate');
    return mockedDate ? new Date(mockedDate) : new Date();
}

/**
 * Calculate days since game start date
 */
function getDaysSinceStart() {
    const today = getCurrentDate();
    const startDate = new Date(GAME_CONFIG.START_DATE);

    // Reset to midnight for accurate calculation
    today.setHours(0, 0, 0, 0);
    startDate.setHours(0, 0, 0, 0);

    const timeDiff = today.getTime() - startDate.getTime();
    return Math.floor(timeDiff / (1000 * 60 * 60 * 24));
}

/**
 * Get today's song index
 */
function getTodaysSongIndex() {
    const songsArrayLength = songs.length;
    const daysSinceStart = getDaysSinceStart();
    return daysSinceStart % songsArrayLength;
}

/**
 * Generate unique game ID for today
 */
function generateGameId() {
    const today = getCurrentDate();
    const dateString = today.toISOString().split('T')[0];
    const songIndex = getTodaysSongIndex();
    return `zimmerdle-${dateString}-${songIndex}`;
}

/**
 * Normalize string for comparison (remove punctuation, lowercase, etc.)
 */
function normalizeString(str) {
    return str.toLowerCase()
              .replace(/[^\w\s]/g, '')
              .replace(/\s+/g, ' ')
              .trim();
}

/**
 * Check if guess matches answer (with fuzzy matching)
 */
function isGuessCorrect(guess, answer) {
    const normalizedGuess = normalizeString(guess);
    const normalizedAnswer = normalizeString(answer);

    // Exact match
    if (normalizedGuess === normalizedAnswer) {
        return true;
    }

    // Check for substantial word overlap (for partial matches)
    const guessWords = normalizedGuess.split(' ').filter(word => word.length > 2);
    const answerWords = normalizedAnswer.split(' ').filter(word => word.length > 2);

    if (guessWords.length === 0 || answerWords.length === 0) {
        return false;
    }

    const matchingWords = guessWords.filter(word =>
        answerWords.some(answerWord =>
            answerWord.includes(word) || word.includes(answerWord)
        )
    );

    // Consider it correct if 50%+ of significant words match
    return matchingWords.length / Math.min(guessWords.length, answerWords.length) >= 0.5;
}

// ===== GAME STATE MANAGEMENT =====

/**
 * Game state object structure:
 * {
 *   gameId: string,
 *   song: object,
 *   guesses: array,
 *   currentLevel: number,
 *   isComplete: boolean,
 *   isWon: boolean,
 *   startTime: number
 * }
 */

let gameState = null;
let currentSong = null;

/**
 * Initialize or load game state
 */
function initializeGameState() {
    const songIndex = getTodaysSongIndex();
    currentSong = songs[songIndex];
    const gameId = generateGameId();

    // Try to load existing state
    const savedState = loadGameState(gameId);

    if (savedState) {
        gameState = savedState;
        console.log('Loaded existing game state');
    } else {
        // Create new game state
        gameState = {
            gameId: gameId,
            song: currentSong,
            guesses: [],
            currentLevel: 0,
            isComplete: false,
            isWon: false,
            startTime: Date.now()
        };
        saveGameState();
        console.log('Created new game state');
    }

    console.log(`Today's song: ${currentSong.answer}`);
}

/**
 * Load game state from localStorage
 */
function loadGameState(gameId) {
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
function saveGameState() {
    try {
        localStorage.setItem(`zimmerdle_${gameState.gameId}`, JSON.stringify(gameState));
    } catch (error) {
        console.error('Error saving game state:', error);
    }
}

// ===== AUDIO PLAYER MANAGEMENT =====

let soundCloudWidget = null;
let isAudioReady = false;

/**
 * Initialize SoundCloud audio player
 */
function initializeAudioPlayer() {
    const iframe = document.getElementById('audio-player');
    if (!iframe) {
        console.error('Audio player iframe not found');
        return;
    }

    // Set iframe source to SoundCloud player
    const trackUrl = encodeURIComponent(currentSong.url);
    iframe.src = `https://w.soundcloud.com/player/?url=${trackUrl}&auto_play=false&buying=false&sharing=false&download=false&show_artwork=false&show_playcount=false&show_user=false&start_track=0&single_active=true`;

    // Wait for SoundCloud API to load
    if (typeof SC !== 'undefined') {
        setupSoundCloudWidget(iframe);
    } else {
        // Load SoundCloud API
        const script = document.createElement('script');
        script.src = 'https://w.soundcloud.com/player/api.js';
        script.onload = () => setupSoundCloudWidget(iframe);
        document.head.appendChild(script);
    }
}

/**
 * Set up SoundCloud widget with event listeners
 */
function setupSoundCloudWidget(iframe) {
    soundCloudWidget = SC.Widget(iframe);

    soundCloudWidget.bind(SC.Widget.Events.READY, () => {
        isAudioReady = true;
        soundCloudWidget.setVolume(50);
        updatePlayButton(false);
        console.log('Audio player ready');
    });

    soundCloudWidget.bind(SC.Widget.Events.FINISH, () => {
        updatePlayButton(false);
    });

    soundCloudWidget.bind(SC.Widget.Events.PAUSE, () => {
        updatePlayButton(false);
    });

    soundCloudWidget.bind(SC.Widget.Events.PLAY, () => {
        updatePlayButton(true);
    });
}

/**
 * Play audio for current guess level
 */
function playAudio() {
    if (!isAudioReady || !soundCloudWidget) {
        showMessage('Audio player not ready. Please wait a moment.', 'error');
        return;
    }

    if (gameState.isComplete) {
        // Play full track when game is complete
        playFullTrack();
        return;
    }

    // Play segment for current level
    const duration = GAME_CONFIG.GUESS_INTERVALS[gameState.currentLevel] * 1000; // Convert to milliseconds
    const startTime = parseTrackTimestamp(currentSong.url);

    // Seek to start position and play
    soundCloudWidget.seekTo(startTime);
    soundCloudWidget.play();

    // Stop after duration
    setTimeout(() => {
        soundCloudWidget.pause();
    }, duration);
}

/**
 * Play full track (when game is complete)
 */
function playFullTrack() {
    const startTime = parseTrackTimestamp(currentSong.url);
    soundCloudWidget.seekTo(startTime);
    soundCloudWidget.play();
}

/**
 * Parse timestamp from URL (format: #t=30 means start at 30 seconds)
 */
function parseTrackTimestamp(url) {
    const match = url.match(/#t=(\d+)/);
    return match ? parseInt(match[1]) * 1000 : 0; // Return milliseconds
}

// ===== UI MANAGEMENT =====

/**
 * Initialize the user interface
 */
function initializeUI() {
    createGameBoard();
    updateUI();
    setupEventListeners();
}

/**
 * Create the game board HTML structure
 */
function createGameBoard() {
    const gameBoard = document.getElementById('game-board');
    if (!gameBoard) return;

    let html = '';

    // Create guess rows
    for (let i = 0; i < GAME_CONFIG.MAX_GUESSES; i++) {
        const guess = gameState.guesses[i];
        const level = Math.min(i, GAME_CONFIG.GUESS_INTERVALS.length - 1);
        const duration = GAME_CONFIG.GUESS_INTERVALS[level];

        let rowClass = 'guess-row-empty';
        let icon = '?';
        let text = '???';

        if (guess) {
            if (guess.correct) {
                rowClass = 'guess-row-correct';
                icon = '✓';
                text = guess.text;
            } else if (guess.skipped) {
                rowClass = 'guess-row-skipped';
                icon = '⏭️';
                text = 'Skipped';
            } else {
                rowClass = 'guess-row-incorrect';
                icon = '✗';
                text = guess.text;
            }
        }

        html += `
            <div class="guess-row ${rowClass}">
                <span class="guess-icon">${icon}</span>
                <span class="guess-text">${text}</span>
                <span class="guess-duration">${duration}s</span>
            </div>
        `;
    }

    gameBoard.innerHTML = html;
}

/**
 * Update UI based on current game state
 */
function updateUI() {
    createGameBoard();
    updateProgressBar();
    updateInputSection();
    updateSkipButton();

    if (gameState.isComplete) {
        showGameComplete();
    }
}

/**
 * Update progress bar
 */
function updateProgressBar() {
    const progressFill = document.querySelector('.progress-fill');
    if (progressFill) {
        const progress = (gameState.guesses.length / GAME_CONFIG.MAX_GUESSES) * 100;
        progressFill.style.width = `${progress}%`;
    }
}

/**
 * Update input section visibility
 */
function updateInputSection() {
    const inputSection = document.getElementById('input-section');
    if (inputSection) {
        inputSection.style.display = gameState.isComplete ? 'none' : 'block';
    }
}

/**
 * Update skip button text
 */
function updateSkipButton() {
    const skipButton = document.getElementById('skip-guess');
    if (skipButton && !gameState.isComplete) {
        const nextLevel = Math.min(gameState.currentLevel + 1, GAME_CONFIG.GUESS_INTERVALS.length - 1);
        const nextDuration = GAME_CONFIG.GUESS_INTERVALS[nextLevel];
        skipButton.textContent = `Skip (+${nextDuration}s)`;
    }
}

/**
 * Update play button state
 */
function updatePlayButton(isPlaying) {
    const playButton = document.getElementById('play-button');
    if (!playButton) return;

    const icon = playButton.querySelector('.play-icon');
    const text = playButton.querySelector('.play-text');

    if (isPlaying) {
        icon.textContent = '⏸️';
        text.textContent = 'Playing...';
        playButton.disabled = true;
    } else {
        icon.textContent = '▶️';
        text.textContent = 'Play';
        playButton.disabled = false;
    }
}

/**
 * Show game completion state
 */
function showGameComplete() {
    // Show result message
    const messageIndex = gameState.isWon ?
        gameState.guesses.filter(g => !g.skipped).length : 0;
    const message = GAME_CONFIG.FEEDBACK_MESSAGES[messageIndex];

    showMessage(message, gameState.isWon ? 'success' : 'info');

    // Show correct answer
    showCorrectAnswer();

    // Show share button
    const shareButton = document.getElementById('share-button');
    if (shareButton) {
        shareButton.style.display = 'block';
    }
}

/**
 * Show the correct answer
 */
function showCorrectAnswer() {
    const messageArea = document.getElementById('message-area');
    if (messageArea) {
        messageArea.innerHTML += `
            <div class="correct-answer">
                <h3>The Answer:</h3>
                <p>${currentSong.answer}</p>
                <a href="${currentSong.url}" target="_blank">Listen on SoundCloud →</a>
            </div>
        `;
    }
}

/**
 * Show message to user
 */
function showMessage(message, type = 'info') {
    const messageArea = document.getElementById('message-area');
    if (!messageArea) return;

    const className = {
        success: 'message-success',
        error: 'message-error',
        info: 'message-info'
    }[type] || 'message-info';

    messageArea.innerHTML = `
        <div class="message ${className}">
            ${message}
        </div>
    `;

    // Auto-hide error messages after 3 seconds
    if (type === 'error') {
        setTimeout(() => {
            if (messageArea.innerHTML.includes(message)) {
                messageArea.innerHTML = '';
            }
        }, 3000);
    }
}

// ===== EVENT HANDLERS =====

/**
 * Handle play button click
 */
function handlePlayClick() {
    playAudio();
}

/**
 * Handle guess submission
 */
function handleGuessSubmit() {
    if (gameState.isComplete) return;

    const guessInput = document.getElementById('guess-input');
    const guess = guessInput.value.trim();

    if (!guess) {
        showMessage('Please enter a guess', 'error');
        return;
    }

    const isCorrect = isGuessCorrect(guess, currentSong.answer);

    // Add guess to game state
    gameState.guesses.push({
        text: guess,
        correct: isCorrect,
        skipped: false,
        level: gameState.currentLevel
    });

    // Update game state
    if (isCorrect) {
        gameState.isComplete = true;
        gameState.isWon = true;
    } else if (gameState.guesses.length >= GAME_CONFIG.MAX_GUESSES) {
        gameState.isComplete = true;
        gameState.isWon = false;
    } else {
        // Move to next level
        gameState.currentLevel = Math.min(
            gameState.currentLevel + 1,
            GAME_CONFIG.GUESS_INTERVALS.length - 1
        );
    }

    // Save and update
    saveGameState();
    updateUI();

    // Clear input
    guessInput.value = '';

    // Track analytics
    trackGuessEvent(guess, isCorrect);
}

/**
 * Handle skip guess
 */
function handleSkipGuess() {
    if (gameState.isComplete) return;

    // Add skip to game state
    gameState.guesses.push({
        text: '',
        correct: false,
        skipped: true,
        level: gameState.currentLevel
    });

    // Update game state
    if (gameState.guesses.length >= GAME_CONFIG.MAX_GUESSES) {
        gameState.isComplete = true;
        gameState.isWon = false;
    } else {
        // Move to next level
        gameState.currentLevel = Math.min(
            gameState.currentLevel + 1,
            GAME_CONFIG.GUESS_INTERVALS.length - 1
        );
    }

    // Save and update
    saveGameState();
    updateUI();

    // Track analytics
    trackSkipEvent();
}

/**
 * Handle share results
 */
function handleShare() {
    const shareText = generateShareText();

    if (navigator.share) {
        // Use native sharing if available
        navigator.share({
            title: `${GAME_CONFIG.NAME} - ${new Date().toLocaleDateString()}`,
            text: shareText,
            url: GAME_CONFIG.URL
        });
    } else if (navigator.clipboard) {
        // Copy to clipboard
        navigator.clipboard.writeText(shareText).then(() => {
            showMessage('Results copied to clipboard!', 'success');
        }).catch(() => {
            showShareTextDialog(shareText);
        });
    } else {
        // Fallback - show in dialog
        showShareTextDialog(shareText);
    }
}

/**
 * Generate share text
 */
function generateShareText() {
    const today = getCurrentDate();
    const dateString = today.toLocaleDateString();
    const attempts = gameState.isWon ?
        gameState.guesses.filter(g => !g.skipped).length : 'X';

    let text = `${GAME_CONFIG.NAME} ${dateString}\n${attempts}/${GAME_CONFIG.MAX_GUESSES}\n\n`;

    // Add emoji representation
    gameState.guesses.forEach(guess => {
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
 * Show share text in a dialog (fallback)
 */
function showShareTextDialog(shareText) {
    prompt('Copy your results:', shareText);
}

// ===== EVENT LISTENERS SETUP =====

function setupEventListeners() {
    // Play button
    const playButton = document.getElementById('play-button');
    if (playButton) {
        playButton.addEventListener('click', handlePlayClick);
    }

    // Guess submission
    const submitButton = document.getElementById('submit-guess');
    const guessInput = document.getElementById('guess-input');

    if (submitButton) {
        submitButton.addEventListener('click', handleGuessSubmit);
    }

    if (guessInput) {
        guessInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                handleGuessSubmit();
            }
        });
    }

    // Skip button
    const skipButton = document.getElementById('skip-guess');
    if (skipButton) {
        skipButton.addEventListener('click', handleSkipGuess);
    }

    // Share button
    const shareButton = document.getElementById('share-button');
    if (shareButton) {
        shareButton.addEventListener('click', handleShare);
    }

    // Help and stats buttons (placeholder functionality)
    const helpButton = document.getElementById('help-button');
    if (helpButton) {
        helpButton.addEventListener('click', () => {
            alert('How to Play:\n\n1. Listen to the audio clip\n2. Guess the movie soundtrack\n3. Each wrong guess reveals more of the song\n4. Try to guess in as few attempts as possible!');
        });
    }

    const statsButton = document.getElementById('stats-button');
    if (statsButton) {
        statsButton.addEventListener('click', () => {
            alert('Statistics feature coming soon!');
        });
    }
}

// ===== ANALYTICS =====

function trackGuessEvent(guess, isCorrect) {
    if (typeof gtag !== 'undefined') {
        gtag('event', 'guess', {
            custom_parameter_1: isCorrect,
            custom_parameter_2: gameState.guesses.length,
            custom_parameter_3: currentSong.answer
        });
    }
}

function trackSkipEvent() {
    if (typeof gtag !== 'undefined') {
        gtag('event', 'skip', {
            custom_parameter_1: gameState.guesses.length,
            custom_parameter_2: currentSong.answer
        });
    }
}

// ===== INITIALIZATION =====

/**
 * Initialize the entire application
 */
function initializeApp() {
    console.log('Initializing Zimmerdle...');

    try {
        // Initialize game state
        initializeGameState();

        // Initialize UI
        initializeUI();

        // Initialize audio player
        initializeAudioPlayer();

        console.log('Zimmerdle initialized successfully!');

    } catch (error) {
        console.error('Failed to initialize Zimmerdle:', error);
        showMessage('Failed to load the game. Please refresh and try again.', 'error');
    }
}

// ===== DEVELOPER UTILITIES =====

// Expose utilities for debugging and testing
window.zimmerdleDebug = {
    gameState: () => gameState,
    currentSong: () => currentSong,
    setMockDate: (date) => {
        localStorage.setItem('mockedDate', date);
        console.log(`Mock date set to ${date}. Reload to apply.`);
    },
    clearMockDate: () => {
        localStorage.removeItem('mockedDate');
        console.log('Mock date cleared. Reload to apply.');
    },
    getSongForDate: (date) => {
        localStorage.setItem('mockedDate', date);
        const index = getTodaysSongIndex();
        localStorage.removeItem('mockedDate');
        return songs[index];
    }
};

// ===== START THE APPLICATION =====

// Wait for DOM and then initialize
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}