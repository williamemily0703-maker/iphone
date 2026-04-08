let germanTTSVoice = null;
let widget;
let feedbackAudio = null;

// Biến để quản lý việc ghi âm giọng nói
let mediaRecorder;
let audioChunks = [];

// Biến quản lý đọc lặp và bôi đen (Đã tối ưu cho iOS/Mobile)
let repeatCounter = 0;
const maxRepeats = 10; // Đọc 10 lần
let textToSpeakGlobal = "";
let currentSelectedText = "";

(function() {
    'use strict';
    initializeVoices();
    if (speechSynthesis.onvoiceschanged !== undefined) {
        speechSynthesis.onvoiceschanged = initializeVoices;
    }
    createWidget();
    addEventListeners();
})();

function initializeVoices() {
    const voices = speechSynthesis.getVoices();
    // Ưu tiên tìm giọng Ava (Enhanced) hoặc Ava (Premium) trên hệ sinh thái Apple
    germanTTSVoice = voices.find(v => v.name.includes("Ava (Enhanced)"))
                  || voices.find(v => v.name.includes("Ava (Premium)"))
                  || voices.find(v => v.name.includes("Ava"))
                  || voices.find(v => v.lang === "en-US");
}

function createWidget() {
    widget = document.createElement('div');
    widget.id = 'german-editor-widget';
    Object.assign(widget.style, {
        position: 'absolute',
        background: 'white',
        border: '1px solid #dbdbdb',
        borderRadius: '8px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
        padding: '8px',
        zIndex: '2147483647',
        display: 'none',
        fontFamily: 'sans-serif',
        minWidth: '250px'
    });

    widget.innerHTML = `
        <div style="display:flex; gap: 8px;">
            <button id="extension-highlight-btn" title="Highlight" style="all: revert; cursor:pointer; padding: 8px;">🎨</button>
            <button id="extension-record-btn" title="Ghi âm & Chấm điểm" style="all: revert; cursor:pointer; padding: 8px;">🎤</button>
        </div>
        <div id="extension-score-display" style="font-size:13px; margin-top:8px; color:black; line-height: 1.5;"></div>
        <div id="extension-hint" style="font-size:12px; margin-top:4px; color:#666;"></div>
    `;
    document.body.appendChild(widget);
}

function addEventListeners() {
    // Lắng nghe cả chuột (PC) và cảm ứng (Mobile)
    document.addEventListener('mouseup', handleSelectionEnd);
    document.addEventListener('touchend', handleSelectionEnd);

    // Trên iOS, cần theo dõi sự kiện thay đổi vùng chọn riêng biệt
    document.addEventListener('selectionchange', () => {
        currentSelectedText = window.getSelection().toString().trim();
    });

    widget.querySelector('#extension-record-btn').addEventListener('click', handleRecordClick);
    widget.querySelector('#extension-highlight-btn').addEventListener('click', handleHighlightClick);
    chrome.runtime.onMessage.addListener(handlePopupCommands);
}

function handleSelectionEnd(event) {
    if (feedbackAudio && !feedbackAudio.paused) {
        feedbackAudio.pause();
        feedbackAudio.currentTime = 0;
    }

    if (widget.contains(event.target)) return;

    if (repeatCounter > 0 && repeatCounter < maxRepeats) {
        speechSynthesis.cancel();
        repeatCounter = maxRepeats;
    }

    widget.style.display = 'none';

    // Gọi lệnh đọc NGAY LẬP TỨC để qua mặt bảo mật chặn tự động phát âm thanh của Apple
    if (currentSelectedText.length > 0) {
        startRepeatingSpeak(currentSelectedText);
    }
}

function handleHighlightClick(event) {
    event.stopPropagation();
    document.execCommand('hiliteColor', false, '#ffff99');
    window.getSelection().removeAllRanges();
    widget.style.display = 'none';
    currentSelectedText = ""; // Reset sau khi highlight
}

function handleRecordClick(event) {
    event.stopPropagation();
    const text = widget.dataset.originalText || '';
    if (!text) {
        alert("Hãy bôi đen một câu tiếng Anh trước đã.");
        return;
    }
    startRecording(text);
}

function handlePopupCommands(request, sender, sendResponse) {
    if (request.action === "toggleEdit") {
        const isEditable = document.body.contentEditable === 'true';
        document.body.contentEditable = !isEditable;
        alert(`Chế độ chỉnh sửa trang đã ${!isEditable ? 'BẬT' : 'TẮT'}.`);
    } else if (request.action === "getHTML") {
        const pageHTML = document.documentElement.outerHTML;
        chrome.runtime.sendMessage({action: "downloadHTML", content: pageHTML});
    }
    sendResponse({status: "completed"});
    return true;
}

function startRepeatingSpeak(text) {
    textToSpeakGlobal = text;
    repeatCounter = 0;
    speechSynthesis.cancel();
    triggerSpeakLoop();
}

function triggerSpeakLoop() {
    if (repeatCounter < maxRepeats) {
        repeatCounter++;
        const utterance = new SpeechSynthesisUtterance(textToSpeakGlobal);
        utterance.lang = 'en-US';
        if (germanTTSVoice) utterance.voice = germanTTSVoice;

        utterance.onend = triggerSpeakLoop;

        utterance.onerror = (e) => {
            console.error("Lỗi SpeechSynthesis:", e);
            repeatCounter = maxRepeats;
            checkSelectionAndShowWidget();
        };

        speechSynthesis.speak(utterance);
    } else {
        if (repeatCounter === maxRepeats) {
             checkSelectionAndShowWidget();
        }
    }
}

function checkSelectionAndShowWidget() {
    // Dùng biến currentSelectedText thay vì query lại getSelection để tránh lỗi mất focus trên iOS
    if (currentSelectedText === textToSpeakGlobal && currentSelectedText.length > 0) {
        showWidgetAfterSpeaking();
    }
}

function showWidgetAfterSpeaking() {
    const selection = window.getSelection();
    if (selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();

    widget.dataset.originalText = textToSpeakGlobal;

    Object.assign(widget.style, {
        left: `${window.scrollX + rect.left}px`,
        top: `${window.scrollY + rect.bottom + 5}px`,
        display: 'block'
    });

    widget.querySelector('#extension-score-display').innerHTML = '';
    widget.querySelector('#extension-hint').textContent = '';
}

async function startRecording(originalText) {
    if (feedbackAudio && !feedbackAudio.paused) {
        feedbackAudio.pause();
        feedbackAudio.currentTime = 0;
    }
    widget.querySelector('#extension-score-display').innerHTML = '';

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

        audioChunks = [];
        mediaRecorder = new MediaRecorder(stream);

        mediaRecorder.ondataavailable = event => {
            audioChunks.push(event.data);
        };

        mediaRecorder.onstop = () => {
            const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
            const audioUrl = URL.createObjectURL(audioBlob);
            const audioPlayer = document.createElement('audio');
            audioPlayer.src = audioUrl;
            audioPlayer.controls = true;
            audioPlayer.style.width = '100%';
            audioPlayer.style.marginTop = '8px';

            widget.querySelector('#extension-score-display').appendChild(audioPlayer);
            stream.getTracks().forEach(track => track.stop());
        };

        mediaRecorder.start();

        const recordBtn = widget.querySelector('#extension-record-btn');
        const hint = widget.querySelector('#extension-hint');
        recordBtn.textContent = '⏳';
        hint.textContent = 'Đang ghi âm... Bấm mic trong tab mới và nói...';

        const oneTimeHandler = (request, sender, sendResponse) => {
            if (request.action === "transcriptFromTranslate") {
                if (mediaRecorder && mediaRecorder.state === "recording") {
                    mediaRecorder.stop();
                }

                const userAnswer = (request.transcript || "").trim();
                if (userAnswer) {
                    scoreAnswer(userAnswer, originalText);
                } else {
                    alert("Không nhận được văn bản từ Google Dịch.");
                }

                recordBtn.textContent = '🎤';
                hint.textContent = '';
                chrome.runtime.onMessage.removeListener(oneTimeHandler);
                chrome.runtime.sendMessage({ action: "closeTranslatePopup" });
            }
            sendResponse({status: "handled"});
            return true;
        };
        chrome.runtime.onMessage.addListener(oneTimeHandler);
        chrome.runtime.sendMessage({ action: "openTranslatePopup" });

    } catch (err) {
        console.error("Lỗi khi truy cập micro:", err);
        alert("Không thể truy cập micro. Vui lòng cấp quyền sử dụng micro cho trang web này trong Cài đặt iOS.");
    }
}

function scoreAnswer(userAnswer, modelAnswer) {
    const cleanAndSplit = (str) => {
        return str.toLowerCase().replace(/[.,?!;:]/g, '').split(/\s+/).filter(Boolean);
    };

    const modelWords = cleanAndSplit(modelAnswer);
    const userWords = cleanAndSplit(userAnswer);

    const userWordFreq = userWords.reduce((acc, word) => {
        acc[word] = (acc[word] || 0) + 1;
        return acc;
    }, {});

    let correctWordCount = 0;

    const resultHTML = modelWords.map(word => {
        if (userWordFreq[word] && userWordFreq[word] > 0) {
            correctWordCount++;
            userWordFreq[word]--;
            return `<span style="color:green; font-weight:bold;">${word}</span>`;
        } else {
            return `<span style="color:red; text-decoration: line-through;">${word}</span>`;
        }
    }).join(' ');

    const score = modelWords.length > 0 ? (correctWordCount / modelWords.length) * 100 : 0;
    const roundedScore = Math.round(score);

    const scoreDiv = document.createElement('div');
    scoreDiv.innerHTML = `
        Điểm: <b>${roundedScore}%</b><br>
        ${resultHTML}<br>
        <i>Bạn nói: ${userAnswer}</i>
    `;

    widget.querySelector('#extension-score-display').prepend(scoreDiv);

    const soundFile = roundedScore === 100 ? 'correct.mp3' : 'wrong.mp3';
    try {
        feedbackAudio = new Audio(chrome.runtime.getURL(soundFile));
        feedbackAudio.play();
    } catch (e) {
        console.error("Không thể phát âm thanh:", e);
    }
}
