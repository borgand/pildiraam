(function() {
    'use strict';

    var elements = {};

    function initElements() {
        elements = {
            tokenInput: document.getElementById('album-token'),
            startButton: document.getElementById('start-slideshow'),
            tokenError: document.getElementById('token-error'),
            intervalSelect: document.getElementById('interval'),
            refreshSelect: document.getElementById('refresh'),
            fullscreenCheck: document.getElementById('fullscreen'),
            clockCheck: document.getElementById('clock'),
            weatherCheck: document.getElementById('weather')
        };
    }

    function isValidToken(token) {
        return /^[A-Za-z0-9]{15}$/.test(token);
    }

    function updateTokenValidation() {
        var token = elements.tokenInput.value.trim();
        var isValid = isValidToken(token);

        if (token.length === 0) {
            elements.tokenInput.classList.remove('valid', 'invalid');
            elements.startButton.disabled = true;
            elements.tokenError.classList.add('hidden');
        } else if (isValid) {
            elements.tokenInput.classList.add('valid');
            elements.tokenInput.classList.remove('invalid');
            elements.startButton.disabled = false;
            elements.tokenError.classList.add('hidden');
        } else {
            elements.tokenInput.classList.add('invalid');
            elements.tokenInput.classList.remove('valid');
            elements.startButton.disabled = true;
            elements.tokenError.classList.remove('hidden');
        }
    }

    function buildSlideshowUrl(token) {
        var baseUrl = '/album/' + token;
        var params = [];

        var interval = elements.intervalSelect.value;
        if (interval !== '15') {
            params.push('interval=' + interval);
        }

        var refresh = elements.refreshSelect.value;
        if (refresh !== '30') {
            params.push('refresh=' + refresh);
        }

        if (elements.fullscreenCheck.checked) {
            params.push('fullscreen=true');
        }

        if (elements.clockCheck.checked) {
            params.push('clock=true');
        }

        if (elements.weatherCheck.checked) {
            params.push('weather=true');
        }

        if (params.length > 0) {
            baseUrl += '?' + params.join('&');
        }

        return baseUrl;
    }

    function startSlideshow() {
        var token = elements.tokenInput.value.trim();

        if (!isValidToken(token)) {
            elements.tokenError.classList.remove('hidden');
            elements.tokenInput.focus();
            return;
        }

        var url = buildSlideshowUrl(token);

        elements.startButton.textContent = 'Loading...';
        elements.startButton.disabled = true;

        setTimeout(function() {
            window.location.href = url;
        }, 500);
    }

    function handleTokenInput() {
        var input = elements.tokenInput.value;

        input = input.replace(/[^A-Za-z0-9]/g, '');

        if (input.length > 15) {
            input = input.substring(0, 15);
        }

        elements.tokenInput.value = input;
        updateTokenValidation();
    }

    function handleKeyPress(event) {
        if (event.key === 'Enter' && !elements.startButton.disabled) {
            event.preventDefault();
            startSlideshow();
        }
    }

    function handlePaste(event) {
        event.preventDefault();

        var paste = (event.clipboardData || window.clipboardData).getData('text');

        var match = paste.match(/[A-Za-z0-9]{15}/);
        if (match) {
            elements.tokenInput.value = match[0];
            updateTokenValidation();
        }
    }

    function addPlaceholderAnimation() {
        var placeholders = [
            'B0z5qAGN1JIFd3y',
            'A8x4mDKL9nHpQ2v',
            'X9w2bVcN5kJhR8s',
            'M3t7zPqW6yLnB4x'
        ];

        var currentIndex = 0;

        setInterval(function() {
            if (elements.tokenInput.value.length === 0 && document.activeElement !== elements.tokenInput) {
                currentIndex = (currentIndex + 1) % placeholders.length;
                elements.tokenInput.placeholder = placeholders[currentIndex];
            }
        }, 3000);
    }

    function addFeatureAnimations() {
        var features = document.querySelectorAll('.feature');
        var observer = new IntersectionObserver(function(entries) {
            entries.forEach(function(entry) {
                if (entry.isIntersecting) {
                    entry.target.style.opacity = '1';
                    entry.target.style.transform = 'translateY(0)';
                }
            });
        }, { threshold: 0.1 });

        features.forEach(function(feature, index) {
            feature.style.opacity = '0';
            feature.style.transform = 'translateY(20px)';
            feature.style.transition = 'opacity 0.6s ease ' + (index * 0.1) + 's, transform 0.6s ease ' + (index * 0.1) + 's';
            observer.observe(feature);
        });
    }

    function init() {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function() {
                initElements();
                bindEvents();
                addPlaceholderAnimation();
                addFeatureAnimations();
            });
        } else {
            initElements();
            bindEvents();
            addPlaceholderAnimation();
            addFeatureAnimations();
        }
    }

    function bindEvents() {
        elements.tokenInput.addEventListener('input', handleTokenInput);
        elements.tokenInput.addEventListener('keypress', handleKeyPress);
        elements.tokenInput.addEventListener('paste', handlePaste);
        elements.startButton.addEventListener('click', startSlideshow);

        elements.tokenInput.addEventListener('focus', function() {
            this.select();
        });

        elements.intervalSelect.addEventListener('change', function() {
            localStorage.setItem('pildiraam_interval', this.value);
        });

        elements.refreshSelect.addEventListener('change', function() {
            localStorage.setItem('pildiraam_refresh', this.value);
        });

        elements.fullscreenCheck.addEventListener('change', function() {
            localStorage.setItem('pildiraam_fullscreen', this.checked);
        });

        elements.clockCheck.addEventListener('change', function() {
            localStorage.setItem('pildiraam_clock', this.checked);
        });

        elements.weatherCheck.addEventListener('change', function() {
            localStorage.setItem('pildiraam_weather', this.checked);
        });

        loadSavedPreferences();
    }

    function loadSavedPreferences() {
        var savedInterval = localStorage.getItem('pildiraam_interval');
        if (savedInterval) {
            elements.intervalSelect.value = savedInterval;
        }

        var savedRefresh = localStorage.getItem('pildiraam_refresh');
        if (savedRefresh) {
            elements.refreshSelect.value = savedRefresh;
        }

        var savedFullscreen = localStorage.getItem('pildiraam_fullscreen');
        if (savedFullscreen === 'true') {
            elements.fullscreenCheck.checked = true;
        }

        var savedClock = localStorage.getItem('pildiraam_clock');
        if (savedClock === 'true') {
            elements.clockCheck.checked = true;
        }

        var savedWeather = localStorage.getItem('pildiraam_weather');
        if (savedWeather === 'true') {
            elements.weatherCheck.checked = true;
        }
    }

    init();
})();