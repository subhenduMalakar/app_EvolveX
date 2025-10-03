// static/script.js
document.addEventListener('DOMContentLoaded', () => {
    // --- DOM Elements ---
    const startBtn = document.getElementById("start-btn");
    const stopBtn = document.getElementById("stop-btn");
    const transcriptDiv = document.getElementById("transcript");
    const statusIndicator = document.getElementById("status-indicator");
    const statusText = document.getElementById("status-text");

    // --- Planogram Elements ---
    const sessionControls = document.getElementById("session-controls");
    const planogramBtn = document.getElementById("planogram-btn");
    const planogramControls = document.getElementById("planogram-controls");
    const imageUploadInput = document.getElementById("video-upload");
    const uploadLabel = document.getElementById("upload-label");
    const checkPlanogramBtn = document.getElementById("check-planogram-btn");
    const cancelPlanogramBtn = document.getElementById("cancel-planogram-btn");


    // --- State Variables ---
    let ws;
    let audioContext;
    let processor;
    let mediaStream;
    let lastAgentMessageElement = null;

    const SEND_SAMPLE_RATE = 16000;
    const RECEIVE_SAMPLE_RATE = 24000;
    const CHUNK_SIZE = 1024;

    // --- UI Update Functions ---
    const updateStatus = (text, statusClass, isError = false) => {
        statusText.textContent = text;
        statusIndicator.className = statusClass;
        if (isError) console.error(text);
    };

    /**
     * Converts a plain text message (potentially with newlines and Markdown)
     * into HTML-safe and formatted content.
     * @param {string} message The raw message string.
     * @returns {string} HTML string.
     */
    const formatMessageContent = (message) => {
        let formattedMessage = message
            .replace(/&/g, '&')
            .replace(/</g, '<')
            .replace(/>/g, '>')
            .replace(/"/g, '"')
            .replace(/'/g, "'")
        formattedMessage = formattedMessage.replace(/\n/g, '<br>');
        formattedMessage = formattedMessage.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        formattedMessage = formattedMessage.replace(/\*(.*?)\*/g, '<em>$1</em>');
        return formattedMessage;
    };

    const logMessage = (sender, message) => {
        const placeholder = document.querySelector('.message-placeholder');
        if (placeholder) placeholder.remove();
        const messageWrapper = document.createElement('div');
        messageWrapper.classList.add('message', sender.toLowerCase());
        const messageContent = document.createElement('div');
        messageContent.classList.add('message-content');
        messageContent.innerHTML = formatMessageContent(message); // Using innerHTML for formatting
        messageWrapper.appendChild(messageContent);
        transcriptDiv.appendChild(messageWrapper);
        if (sender === 'Agent') {
            lastAgentMessageElement = messageContent;
        }
        transcriptDiv.scrollTop = transcriptDiv.scrollHeight;
    };

    // --- NEW: Function to log an image message ---
    const logVideo = (sender, videoUrl, altText = '') => {
        const placeholder = document.querySelector('.message-placeholder');
        if (placeholder) placeholder.remove();

        const messageWrapper = document.createElement('div');
        messageWrapper.classList.add('message', sender.toLowerCase());

        const messageContent = document.createElement('div');
        messageContent.classList.add('message-content');

        const videoElement = document.createElement('video');
        videoElement.src = videoUrl;
        videoElement.controls = true;
        videoElement.classList.add('chat-video');
        videoElement.alt = altText;
        // Fixed width and height
        // videoElement.style.width = '100px';
        // videoElement.style.height = '200px';

        messageContent.appendChild(videoElement);
        messageWrapper.appendChild(messageContent);
        transcriptDiv.appendChild(messageWrapper);

        transcriptDiv.scrollTop = transcriptDiv.scrollHeight;
    };

    // --- Web Audio and WebSocket Logic (Unchanged) ---
    const playPcmAudio = async (base64Audio) => { /* ... unchanged ... */
        try { if (!audioContext || audioContext.sampleRate !== RECEIVE_SAMPLE_RATE) { if (audioContext) await audioContext.close(); audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: RECEIVE_SAMPLE_RATE }); } if (lastAgentMessageElement) { lastAgentMessageElement.classList.add('speaking'); } const binaryString = window.atob(base64Audio); const len = binaryString.length; const bytes = new Uint8Array(len); for (let i = 0; i < len; i++) { bytes[i] = binaryString.charCodeAt(i); } const pcmData = new Int16Array(bytes.buffer); const float32Data = new Float32Array(pcmData.length); for (let i = 0; i < pcmData.length; i++) { float32Data[i] = pcmData[i] / 32768.0; } const audioBuffer = audioContext.createBuffer(1, float32Data.length, RECEIVE_SAMPLE_RATE); audioBuffer.getChannelData(0).set(float32Data); const source = audioContext.createBufferSource(); source.buffer = audioBuffer; source.connect(audioContext.destination); source.start(0); source.onended = () => { if (lastAgentMessageElement) { lastAgentMessageElement.classList.remove('speaking'); } }; } catch (err) { updateStatus('Audio playback error', 'error', true); logMessage('System', `Error playing audio: ${err.message}`); }
    };
    const initAudioProcessing = async (stream) => { /* ... unchanged ... */
        mediaStream = stream; if (!audioContext || audioContext.state === 'closed' || audioContext.sampleRate !== SEND_SAMPLE_RATE) { audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: SEND_SAMPLE_RATE }); } const source = audioContext.createMediaStreamSource(stream); processor = audioContext.createScriptProcessor(CHUNK_SIZE, 1, 1); processor.onaudioprocess = (e) => { if (!ws || ws.readyState !== WebSocket.OPEN) return; const inputData = e.inputBuffer.getChannelData(0); const pcmData = new Int16Array(inputData.length); for (let i = 0; i < inputData.length; i++) { pcmData[i] = Math.max(-1, Math.min(1, inputData[i])) * 32767; } const data = btoa(String.fromCharCode.apply(null, new Uint8Array(pcmData.buffer))); ws.send("audio:" + data); }; source.connect(processor); processor.connect(audioContext.destination);
    };
    const stopAllProcessing = () => { /* ... unchanged ... */
        if (ws && ws.readyState === WebSocket.OPEN) { ws.send("stop"); ws.close(); } if (processor) { processor.disconnect(); processor = null; } if (mediaStream) { mediaStream.getTracks().forEach(track => track.stop()); mediaStream = null; } if (audioContext && audioContext.state !== 'closed') { audioContext.close(); audioContext = null; } if (lastAgentMessageElement) { lastAgentMessageElement.classList.remove('speaking'); } startBtn.disabled = false; stopBtn.disabled = true; updateStatus('Idle', 'idle');
    };

    // --- Planogram Check Logic ---
    const showPlanogramMode = (show) => {
        if (show) {
            sessionControls.classList.add('hidden');
            planogramBtn.classList.add('hidden');
            planogramControls.classList.remove('hidden');
        } else {
            sessionControls.classList.remove('hidden');
            planogramBtn.classList.remove('hidden');
            planogramControls.classList.add('hidden');
            imageUploadInput.value = ''; // Reset file input
            checkPlanogramBtn.disabled = true;
            uploadLabel.querySelector('span').textContent = 'Select video';
        }
    };

    const handlePlanogramCheck = async () => {
        const file = imageUploadInput.files[0];
        if (!file) {
            logMessage('System', 'Please select an video file first.');
            return;
        }

        // The video has already been logged by the change event listener
        // logMessage('User', `Checking planogram for video: ${file.name}`); // No longer needed here
        
        checkPlanogramBtn.disabled = true;
        checkPlanogramBtn.querySelector('span').textContent = 'Checking...';
        updateStatus('Analyzing...', 'connecting');
        
        // Add a temporary "Analyzing..." message from the system
        logMessage('System', 'Analyzing video for planogram compliance...');


        const formData = new FormData();
        formData.append('image', file);

        try {
            const response = await fetch('/check_planogram', {
                method: 'POST',
                body: formData,
            });

            const data = await response.json();

            if (response.ok) {
                logMessage('Agent', data.response);
            } else {
                logMessage('System', `Error: ${data.error || 'Unknown error occurred'}`);
                updateStatus('Error', 'error', true);
            }
        } catch (error) {
            logMessage('System', `Failed to connect to the server: ${error.message}`);
            updateStatus('Error', 'error', true);
        } finally {
            checkPlanogramBtn.disabled = false;
            checkPlanogramBtn.querySelector('span').textContent = 'Check video';
            showPlanogramMode(false); // Go back to main controls after check
            updateStatus('Idle', 'idle');
        }
    };


    // --- Event Listeners ---
    startBtn.addEventListener("click", () => {
        planogramBtn.disabled = true; // Disable planogram while in session
        startBtn.disabled = true;
        stopBtn.disabled = false;
        updateStatus("Connecting...", 'connecting');
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
        ws.onopen = () => {
            navigator.mediaDevices.getUserMedia({ audio: true })
                .then(stream => {
                    updateStatus("Microphone Active", 'active');
                    initAudioProcessing(stream);
                })
                .catch(err => {
                    logMessage("System", "Microphone access denied. Please grant permission and try again.");
                    updateStatus("Mic Error", 'error', true);
                    stopAllProcessing();
                });
        };
        ws.onmessage = async (event) => {
            const firstColonIndex = event.data.indexOf(':');
            if (firstColonIndex === -1) {
                console.warn("Received malformed message:", event.data);
                return;
            }
            const type = event.data.substring(0, firstColonIndex);
            const content = event.data.substring(firstColonIndex + 1);
            if (type === 'audio') {
                await playPcmAudio(content);
            } else if (type === 'text') {
                logMessage("Agent", content);
                if (lastAgentMessageElement) {
                    lastAgentMessageElement.classList.remove('speaking');
                }
            } else if (type === 'ui_text') {
                const secondColonIndex = content.indexOf(':');
                if (secondColonIndex !== -1) {
                    const sender = content.substring(0, secondColonIndex);
                    const message = content.substring(secondColonIndex + 1);
                    logMessage(sender, message);
                } else {
                    logMessage('System', content);
                }
            }
        };
        ws.onerror = (err) => {
            logMessage("System", "WebSocket error. Session terminated.");
            updateStatus("Error", 'error', true);
            stopAllProcessing();
        };
        ws.onclose = () => {
            planogramBtn.disabled = false; // Re-enable planogram button
            stopAllProcessing();
        };
    });

    stopBtn.addEventListener("click", () => {
        stopAllProcessing();
    });

    // --- Planogram Event Listeners ---
    planogramBtn.addEventListener('click', () => {
        // Ensure voice session is stopped if active
        if (!stopBtn.disabled) { // If stopBtn is not disabled, means session is active
            stopAllProcessing(); 
        }
        showPlanogramMode(true);
    });

    cancelPlanogramBtn.addEventListener('click', () => {
        showPlanogramMode(false);
    });

    // --- MODIFIED: imageUploadInput change listener ---
    imageUploadInput.addEventListener('change', (event) => {
        if (event.target.files.length > 0) {
            const file = event.target.files[0];
            checkPlanogramBtn.disabled = false;
            
            const fileName = file.name;
            uploadLabel.querySelector('span').textContent = fileName.length > 20 ? fileName.substring(0, 17) + '...' : fileName;

            // Read the file as a Data URL and display it
            const reader = new FileReader();
            reader.onload = (e) => {
                logVideo('User', e.target.result, `Uploaded video: ${fileName}`);
            };
            reader.readAsDataURL(file); // This starts the reading process
        } else {
            checkPlanogramBtn.disabled = true;
            uploadLabel.querySelector('span').textContent = 'Select video';
        }
    });

    checkPlanogramBtn.addEventListener('click', handlePlanogramCheck);
});