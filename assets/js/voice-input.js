/**
 * Gahonsh Freelancing — browser voice input and recording detector.
 *
 * The microphone stream never leaves the browser. Speech recognition uses the
 * browser's own service (Chrome/Edge may use Google/Microsoft, Safari may use
 * Apple); GAHONSH receives only the text the member chooses to send.
 *
 * The detector is deliberately conservative: quiet, clipped, choppy, short,
 * empty or low-confidence speech is flagged before its text is placed in the
 * chat box. Nothing here posts a job, sends a proposal or calls a server.
 */
(function () {
    'use strict';

    var LANGUAGES = [
        { code: 'en-IN', label: 'English (India)' },
        { code: 'hi-IN', label: 'हिंदी (Hindi)' },
        { code: 'en-US', label: 'English (US)' },
        { code: 'bn-IN', label: 'বাংলা (Bengali)' },
        { code: 'mr-IN', label: 'मराठी (Marathi)' },
        { code: 'ta-IN', label: 'தமிழ் (Tamil)' },
        { code: 'te-IN', label: 'తెలుగు (Telugu)' },
        { code: 'gu-IN', label: 'ગુજરાતી (Gujarati)' },
        { code: 'kn-IN', label: 'ಕನ್ನಡ (Kannada)' },
        { code: 'ml-IN', label: 'മലയാളം (Malayalam)' },
        { code: 'pa-IN', label: 'ਪੰਜਾਬੀ (Punjabi)' },
        { code: 'ur-PK', label: 'اردو (Urdu)' },
        { code: 'ar-SA', label: 'العربية (Arabic)' },
        { code: 'es-ES', label: 'Español' },
        { code: 'fr-FR', label: 'Français' },
        { code: 'de-DE', label: 'Deutsch' },
        { code: 'zh-CN', label: '中文 (Chinese)' },
        { code: 'ja-JP', label: '日本語 (Japanese)' },
        { code: 'ko-KR', label: '한국어 (Korean)' },
        { code: 'zh-TW', label: '中文 (繁體)' },
        { code: 'ru-RU', label: 'Русский (Russian)' },
        { code: 'pt-BR', label: 'Português (Brasil)' },
        { code: 'id-ID', label: 'Bahasa Indonesia' },
        { code: 'ms-MY', label: 'Bahasa Melayu' },
        { code: 'tr-TR', label: 'Türkçe' },
        { code: 'vi-VN', label: 'Tiếng Việt' },
        { code: 'th-TH', label: 'ไทย (Thai)' },
        { code: 'nl-NL', label: 'Nederlands' },
        { code: 'it-IT', label: 'Italiano' },
        { code: 'pl-PL', label: 'Polski' },
        { code: 'fa-IR', label: 'فارسی (Persian)' },
        { code: 'he-IL', label: 'עברית (Hebrew)' },
        { code: 'sw-KE', label: 'Kiswahili' },
        { code: 'fil-PH', label: 'Filipino' },
        { code: 'ne-NP', label: 'नेपाली (Nepali)' }
    ];

    var FILLER = /^(?:um+|uh+|erm+|hmm+|mmm+|अं+|उम+)$/i;
    var SILENCE_RMS = 0.006;
    var SPEECH_RMS = 0.012;
    var MAX_RECORD_MS = 15000;
    var SILENCE_STOP_FRAMES = 40;
    var HINGLISH = /\b(kya|hai|hain|chahiye|chahie|karna|karni|kar|mujhe|mera|meri|aap|nahi|haan|bana|banao|kitna|kitne|kaise|kaam|project|file|job)\b/i;

    function clamp01(value) {
        var n = Number(value);
        if (!isFinite(n)) return 0;
        return n < 0 ? 0 : n > 1 ? 1 : n;
    }

    function round(value, places) {
        var p = Math.pow(10, places == null ? 2 : places);
        return Math.round(Number(value || 0) * p) / p;
    }

    function normalizeTranscript(raw) {
        var text = String(raw == null ? '' : raw)
            .replace(/\r/g, ' ')
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .replace(/[ \t]+/g, ' ')
            .replace(/\s*\n+\s*/g, ' ')
            .replace(/[।॥]/g, '.')
            .replace(/\s+([,.;:!?])/g, '$1')
            .replace(/([,.;:!?])\1+/g, '$1')
            .trim();
        var words = text.split(/\s+/).filter(Boolean);
        while (words.length && FILLER.test(words[0].replace(/[.,!?;:]+$/g, ''))) words.shift();
        while (words.length && FILLER.test(words[words.length - 1].replace(/[.,!?;:]+$/g, ''))) words.pop();
        return words.join(' ').replace(/\s+/g, ' ').trim();
    }

    function scriptCounts(text) {
        var out = { devanagari: 0, latin: 0, arabic: 0, han: 0, kana: 0, hangul: 0, cyrillic: 0, other: 0 };
        var chars = String(text || '').match(/[\u0900-\u097F\u0600-\u06FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\u0400-\u04FFA-Za-z]/g) || [];
        chars.forEach(function (ch) {
            if (/[\u0900-\u097F]/.test(ch)) out.devanagari += 1;
            else if (/[\u0600-\u06FF]/.test(ch)) out.arabic += 1;
            else if (/[\u4E00-\u9FFF]/.test(ch)) out.han += 1;
            else if (/[\u3040-\u30FF]/.test(ch)) out.kana += 1;
            else if (/[\uAC00-\uD7AF]/.test(ch)) out.hangul += 1;
            else if (/[\u0400-\u04FF]/.test(ch)) out.cyrillic += 1;
            else if (/[A-Za-z]/.test(ch)) out.latin += 1;
            else out.other += 1;
        });
        return out;
    }

    function detectLanguage(text) {
        var s = scriptCounts(text);
        if (s.devanagari > 0 && s.devanagari >= s.latin) return 'hi';
        if (s.arabic > 0 && s.arabic >= s.latin) return 'ar';
        if (s.kana > 0) return 'ja';
        if (s.han > 0 && s.han >= s.latin) return 'zh';
        if (s.hangul > 0) return 'ko';
        if (s.cyrillic > 0 && s.cyrillic >= s.latin) return 'ru';
        if (s.latin > 0) return 'en';
        return 'other';
    }

    function chooseLocale(text, preferred) {
        var lang = detectLanguage(text);
        var p = String(preferred || '');
        if (lang === 'ar' && /^(ur|fa)\b/i.test(p)) return p;
        if (lang === 'hi' && /^(bn|mr|ne)\b/i.test(p)) return p;
        if (lang === 'zh' && /^zh\b/i.test(p)) return p;
        if (lang === 'hi') return 'hi-IN';
        if (lang === 'ar') return 'ar-SA';
        if (lang === 'zh') return 'zh-CN';
        if (lang === 'ja') return 'ja-JP';
        if (lang === 'ko') return 'ko-KR';
        if (lang === 'ru') return 'ru-RU';
        if (lang === 'en' && HINGLISH.test(text)) return 'en-IN';
        return p || 'en-IN';
    }

    function languageLabel(code) {
        var found = LANGUAGES.filter(function (l) { return l.code === code; })[0];
        return found ? found.label : String(code || 'English (India)');
    }

    function analyzeFrames(frames, frameMs) {
        var values = Array.isArray(frames) ? frames : [];
        var ms = Number(frameMs) > 0 ? Number(frameMs) : 100;
        var n = values.length;
        var sum = 0, peak = 0, silent = 0, clipped = 0, speech = 0, speechSum = 0;
        var first = -1, last = -1;
        for (var i = 0; i < n; i += 1) {
            var v = clamp01(values[i]);
            sum += v;
            if (v > peak) peak = v;
            if (v < SILENCE_RMS) silent += 1;
            if (v >= 0.98) clipped += 1;
            if (v >= SPEECH_RMS) {
                speech += 1;
                speechSum += v;
                if (first < 0) first = i;
                last = i;
            }
        }
        var cutCount = 0, maxGapFrames = 0, run = 0;
        for (var j = first; j >= 0 && j <= last; j += 1) {
            if (clamp01(values[j]) >= SPEECH_RMS) {
                if (run > 0) {
                    if (run >= 3) cutCount += 1;
                    if (run > maxGapFrames) maxGapFrames = run;
                    run = 0;
                }
            } else {
                run += 1;
            }
        }
        var speechDurationSec = first >= 0 ? ((last - first + 1) * ms) / 1000 : 0;
        return {
            frameCount: n,
            frameMs: ms,
            durationSec: round((n * ms) / 1000, 2),
            speechDurationSec: round(speechDurationSec, 2),
            avgRms: round(n ? sum / n : 0, 4),
            avgSpeechRms: round(speech ? speechSum / speech : 0, 4),
            peakRms: round(peak, 4),
            silenceRatio: round(n ? silent / n : 0, 3),
            speechRatio: round(n ? speech / n : 0, 3),
            clippingRatio: round(n ? clipped / n : 0, 3),
            cutCount: cutCount,
            maxGapSec: round((maxGapFrames * ms) / 1000, 2),
            leadingSilenceSec: round(first >= 0 ? (first * ms) / 1000 : 0, 2),
            trailingSilenceSec: round(last >= 0 ? ((n - 1 - last) * ms) / 1000 : 0, 2)
        };
    }

    function audioAssessment(metrics) {
        var reasons = [];
        var score = 100;
        if (!metrics.frameCount || !metrics.speechDurationSec) {
            return { score: 0, level: 'poor', reasons: ['no_audio'] };
        }
        if (metrics.speechDurationSec < 0.8) {
            score -= 45;
            reasons.push('too_short');
        }
        if (metrics.avgSpeechRms < 0.02) {
            score -= 35;
            reasons.push('too_quiet');
        } else if (metrics.avgSpeechRms < 0.035) {
            score -= 15;
            reasons.push('quiet');
        }
        if (metrics.clippingRatio > 0.08 || metrics.peakRms > 0.995) {
            score -= 30;
            reasons.push('clipped');
        }
        if (metrics.cutCount >= 4 || metrics.maxGapSec >= 1.2) {
            score -= 25;
            reasons.push('choppy');
        } else if (metrics.cutCount >= 2 || metrics.maxGapSec >= 0.8) {
            score -= 12;
            reasons.push('gaps');
        }
        if (metrics.durationSec > 60) {
            score -= 15;
            reasons.push('too_long');
        }
        score = Math.max(0, Math.min(100, score));
        return {
            score: score,
            level: score >= 80 ? 'good' : score >= 55 ? 'fair' : 'poor',
            reasons: reasons
        };
    }

    function transcriptAssessment(transcript, confidence) {
        var text = normalizeTranscript(transcript);
        var reasons = [];
        if (!text) return { score: 0, level: 'poor', reasons: ['no_speech'], text: '' };
        var words = text.split(/\s+/).filter(Boolean);
        var score = 100;
        if (words.length < 2 && text.length < 10) {
            score -= 45;
            reasons.push('too_short_text');
        }
        if (words.length > 80) {
            score -= 10;
            reasons.push('too_long_text');
        }
        var c = Number(confidence);
        if (isFinite(c) && c > 0) {
            if (c < 0.4) {
                score -= 40;
                reasons.push('low_confidence');
            } else if (c < 0.65) {
                score -= 18;
                reasons.push('uncertain');
            }
        }
        var clean = text.replace(/[\p{L}\p{N}\s]/gu, '');
        var letterCount = text.replace(/\s/g, '').length;
        if (letterCount && clean.length / letterCount > 0.35) {
            score -= 30;
            reasons.push('unclear_speech');
        }
        if (detectLanguage(text) === 'other' && !/\p{L}/u.test(text)) {
            score -= 20;
            reasons.push('unsupported_script');
        }
        score = Math.max(0, Math.min(100, score));
        return {
            score: score,
            level: score >= 80 ? 'good' : score >= 55 ? 'fair' : 'poor',
            reasons: reasons,
            text: text
        };
    }

    function assessVoice(input) {
        var data = input || {};
        var metrics = analyzeFrames(data.frames, data.frameMs);
        var audio = audioAssessment(metrics);
        var transcript = transcriptAssessment(data.transcript, data.confidence);
        var reasons = audio.reasons.concat(transcript.reasons).filter(function (r, i, all) {
            return all.indexOf(r) === i;
        });
        var score = Math.min(audio.score, transcript.score);
        var level = score >= 80 ? 'good' : score >= 55 ? 'fair' : 'poor';
        return {
            ok: level !== 'poor' && !!transcript.text,
            level: level,
            score: score,
            reasons: reasons,
            text: transcript.text,
            lang: detectLanguage(transcript.text),
            locale: chooseLocale(transcript.text, data.lang),
            confidence: Number(data.confidence) || 0,
            metrics: metrics,
            audio: audio,
            transcript: transcript
        };
    }

    function isSupported() {
        return !!(navigator && navigator.mediaDevices && navigator.mediaDevices.getUserMedia &&
            (window.AudioContext || window.webkitAudioContext));
    }

    function canTranscribe() {
        return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    }

    function createSession(options) {
        var opts = options || {};
        var active = false;
        var startedAt = 0;
        var frames = [];
        var timer = null;
        var maxTimer = null;
        var stream = null;
        var audioCtx = null;
        var source = null;
        var analyser = null;
        var recognition = null;
        var finalText = '';
        var interimText = '';
        var confidence = 0;
        var recognitionError = '';
        var stopping = false;
        var cancelled = false;
        var speechSeen = false;
        var silentRun = 0;

        function emit(name, payload) {
            if (typeof opts[name] === 'function') {
                try { opts[name](payload); } catch (e) { /* a UI callback must not stop recording */ }
            }
        }

        function elapsedSec() {
            return startedAt ? Math.max(0, (Date.now() - startedAt) / 1000) : 0;
        }

        function cleanup() {
            if (timer) { clearTimeout(timer); timer = null; }
            if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
            if (recognition) {
                try { recognition.onresult = null; recognition.onerror = null; recognition.onend = null; } catch (e) { /* ignore */ }
                try { recognition.abort(); } catch (e) { /* ignore */ }
                recognition = null;
            }
            if (stream) {
                stream.getTracks().forEach(function (track) { try { track.stop(); } catch (e) { /* ignore */ } });
                stream = null;
            }
            if (source) { try { source.disconnect(); } catch (e) { /* ignore */ } source = null; }
            if (analyser) { try { analyser.disconnect(); } catch (e) { /* ignore */ } analyser = null; }
            if (audioCtx) { try { audioCtx.close(); } catch (e) { /* ignore */ } audioCtx = null; }
        }

        function tick() {
            if (!active || !analyser) return;
            var data = new Float32Array(analyser.fftSize);
            analyser.getFloatTimeDomainData(data);
            var sum = 0;
            for (var i = 0; i < data.length; i += 1) sum += data[i] * data[i];
            var rms = Math.sqrt(sum / data.length);
            frames.push(rms);
            if (rms >= SPEECH_RMS) {
                speechSeen = true;
                silentRun = 0;
            } else if (speechSeen) {
                silentRun += 1;
            }
            var remaining = Math.max(0, Math.ceil((MAX_RECORD_MS - (Date.now() - startedAt)) / 1000));
            emit('onLevel', { rms: round(rms, 4), elapsed: round(elapsedSec(), 1), remaining: remaining, speaking: rms >= SPEECH_RMS });
            if (speechSeen && silentRun >= SILENCE_STOP_FRAMES) {
                stop();
                return;
            }
            timer = setTimeout(tick, 100);
        }

        async function start() {
            if (active) return;
            if (!isSupported()) throw new Error('Voice recording is not supported in this browser.');
            stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
            });
            try {
            var Ctx = window.AudioContext || window.webkitAudioContext;
            audioCtx = new Ctx();
            if (audioCtx.state === 'suspended') { try { await audioCtx.resume(); } catch (e) { /* ignore */ } }
            source = audioCtx.createMediaStreamSource(stream);
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 1024;
            source.connect(analyser);
            active = true;
            stopping = false;
            cancelled = false;
            startedAt = Date.now();
            frames = [];
            finalText = '';
            interimText = '';
            confidence = 0;
            recognitionError = '';
            speechSeen = false;
            silentRun = 0;
            var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (SR) {
                try {
                    recognition = new SR();
                    recognition.lang = opts.lang || 'en-IN';
                    recognition.interimResults = true;
                    recognition.continuous = false;
                    recognition.maxAlternatives = 3;
                    recognition.onresult = function (event) {
                        var interim = '';
                        for (var i = event.resultIndex; i < event.results.length; i += 1) {
                            var result = event.results[i];
                            var alt = result[0];
                            if (result.isFinal) {
                                finalText = (finalText + ' ' + (alt.transcript || '')).trim();
                                confidence = Math.max(confidence, Number(alt.confidence) || 0);
                            } else {
                                interim += ' ' + (alt.transcript || '');
                            }
                        }
                        interimText = interim.trim();
                        emit('onInterim', {
                            text: (finalText + ' ' + interimText).trim(),
                            finalText: finalText,
                            confidence: confidence,
                            elapsed: round(elapsedSec(), 1)
                        });
                    };
                    recognition.onerror = function (event) {
                        recognitionError = String((event && event.error) || 'speech-error');
                        // Keep the independent microphone capture alive; the browser
                        // speech service can fail even while the mic is recording.
                    };
                    recognition.onend = function () {
                        // Chrome/Edge can end the speech service with a network error
                        // while the microphone stream is still healthy. Do not stop the
                        // audio capture early: keep collecting frames until silence or
                        // the 15-second limit so the user gets a truthful diagnostic.
                        if (active && !stopping && !recognitionError) stop();
                    };
                    recognition.start();
                } catch (e) {
                    recognitionError = e.message || 'speech-recognition-unavailable';
                    recognition = null;
                }
            } else {
                recognitionError = 'speech-recognition-unavailable';
            }
            emit('onStart', { locale: opts.lang || 'en-IN', canTranscribe: !!recognition, maxSeconds: Math.round(MAX_RECORD_MS / 1000) });
            tick();
            maxTimer = setTimeout(function () { stop(); }, MAX_RECORD_MS);
            } catch (error) {
                cleanup();
                throw error;
            }
        }

        function stop() {
            if (!active || stopping) return Promise.resolve(null);
            stopping = true;
            active = false;
            if (timer) { clearTimeout(timer); timer = null; }
            if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
            var wait = 0;
            if (recognition) {
                try { recognition.stop(); } catch (e) { /* ignore */ }
                wait = 650;
            }
            return new Promise(function (resolve) {
                setTimeout(function () {
                    if (cancelled) {
                        cleanup();
                        stopping = false;
                        resolve(null);
                        return;
                    }
                    var result = {
                        frames: frames.slice(),
                        frameMs: 100,
                        transcript: (finalText + ' ' + interimText).trim(),
                        confidence: confidence,
                        durationSec: round(elapsedSec(), 1),
                        error: recognitionError,
                        locale: opts.lang || 'en-IN'
                    };
                    cleanup();
                    stopping = false;
                    emit('onResult', result);
                    resolve(result);
                }, wait);
            });
        }

        function cancel() {
            if (!active && !stopping) return;
            cancelled = true;
            active = false;
            stopping = false;
            cleanup();
            emit('onCancel', {});
        }

        return {
            start: start,
            stop: stop,
            cancel: cancel,
            isActive: function () { return active; },
            elapsed: elapsedSec
        };
    }

    window.GahonshVoice = {
        LANGUAGES: LANGUAGES,
        normalizeTranscript: normalizeTranscript,
        detectLanguage: detectLanguage,
        chooseLocale: chooseLocale,
        languageLabel: languageLabel,
        analyzeFrames: analyzeFrames,
        assessVoice: assessVoice,
        isSupported: isSupported,
        canTranscribe: canTranscribe,
        createSession: createSession,
        MAX_RECORD_MS: MAX_RECORD_MS
    };
})();
