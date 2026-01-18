(function() {
    'use strict';

    var SlideshowApp = {
        config: {
            interval: 15000,
            pollingInterval: 3000, // Poll every 3 seconds while downloading
            refreshInterval: 60 * 60 * 1000, // Check for new photos every hour
            fullscreen: false,
            weather: false,
            clock: false,
            windowSize: 20
        },
        state: {
            images: [],
            recentImageIds: [], // IDs of images added within last 30 days
            currentIndex: 0,
            windowStart: 0,
            isPlaying: true,
            albumToken: '',
            intervalId: null,
            pollingIntervalId: null,
            refreshIntervalId: null,
            progressIntervalId: null,
            progressStartTime: 0,
            isLoading: false,
            touchStartX: 0,
            touchStartY: 0,
            preloadWindow: 3, // Number of images to preload around current position
            errorState: null,
            autoRecoveryTimerId: null,
            downloadComplete: false
        },
        elements: {},
        imageElements: [] // Store references to created img elements
    };

    function getAlbumToken() {
        var path = window.location.pathname;
        var matches = path.match(/\/album\/([A-Za-z0-9]{15})/);
        return matches ? matches[1] : null;
    }

    function getUrlParams() {
        var params = {};
        var search = window.location.search.substring(1);
        if (search) {
            var pairs = search.split('&');
            for (var i = 0; i < pairs.length; i++) {
                var pair = pairs[i].split('=');
                if (pair.length === 2) {
                    params[decodeURIComponent(pair[0])] = decodeURIComponent(pair[1]);
                }
            }
        }
        return params;
    }

    function parseConfig() {
        var params = getUrlParams();

        if (params.interval) {
            var interval = parseInt(params.interval, 10);
            if (interval >= 5 && interval <= 300) {
                SlideshowApp.config.interval = interval * 1000;
            }
        }

        if (params.refresh) {
            var refresh = parseInt(params.refresh, 10);
            if (refresh >= 5 && refresh <= 1440) {
                SlideshowApp.config.refreshInterval = refresh * 60 * 1000;
            }
        }

        SlideshowApp.config.fullscreen = params.fullscreen === 'true';
        SlideshowApp.config.weather = params.weather === 'true';
        SlideshowApp.config.clock = params.clock === 'true';
    }

    function initElements() {
        SlideshowApp.elements = {
            loadingScreen: document.getElementById('loading-screen'),
            errorScreen: document.getElementById('error-screen'),
            errorMessage: document.getElementById('error-message'),
            retryButton: document.getElementById('retry-button'),
            slideshowContainer: document.getElementById('slideshow-container'),
            imageViewport: document.getElementById('image-viewport'),
            imageSlider: document.getElementById('image-slider'),
            controls: document.getElementById('controls'),
            prevButton: document.getElementById('prev-button'),
            playPauseButton: document.getElementById('play-pause-button'),
            nextButton: document.getElementById('next-button'),
            fullscreenButton: document.getElementById('fullscreen-button'),
            clockOverlay: document.getElementById('clock-overlay'),
            timeDisplay: document.getElementById('time-display'),
            dateDisplay: document.getElementById('date-display'),
            weatherOverlay: document.getElementById('weather-overlay'),
            weatherIcon: document.getElementById('weather-icon'),
            weatherTemp: document.getElementById('weather-temp'),
            weatherLocation: document.getElementById('weather-location'),
            albumName: document.getElementById('album-name'),
            photoCaption: document.getElementById('photo-caption'),
            batchNotes: document.getElementById('batch-notes'),
            photoCounter: document.getElementById('photo-counter'),
            lastSync: document.getElementById('last-sync'),
            progressBar: document.getElementById('progress-bar'),
            progressFill: document.getElementById('progress-fill')
        };
    }

    function showError(message, canRetry) {
        SlideshowApp.elements.loadingScreen.classList.add('hidden');
        SlideshowApp.elements.slideshowContainer.classList.add('hidden');
        SlideshowApp.elements.errorMessage.textContent = message;
        SlideshowApp.elements.errorScreen.classList.remove('hidden');

        // Enable/disable retry button based on error type
        SlideshowApp.elements.retryButton.disabled = !canRetry;
        if (!canRetry) {
            SlideshowApp.elements.retryButton.textContent = 'Retry Disabled';
            SlideshowApp.elements.retryButton.style.opacity = '0.5';
        } else {
            SlideshowApp.elements.retryButton.textContent = 'Retry';
            SlideshowApp.elements.retryButton.style.opacity = '1';
        }
    }

    function hideError() {
        SlideshowApp.elements.errorScreen.classList.add('hidden');
        SlideshowApp.state.errorState = null;
        clearAutoRecoveryTimer();
    }

    function handleErrorState(errorData) {
        SlideshowApp.state.errorState = errorData;
        var message = errorData.errorMessage || 'Failed to load album';

        if (errorData.errorCode === 509 || errorData.errorCode === 429) {
            message = 'iCloud rate limit reached. Please use the retry button or wait for automatic retry in 60 minutes. Avoid reloading the page to prevent further rate limiting.';
        }

        showError(message, errorData.canRetry);

        // Set up 60-minute auto-recovery timer for rate limiting errors
        if (errorData.errorCode === 509 || errorData.errorCode === 429) {
            setupAutoRecoveryTimer();

            // Stop any ongoing metadata polling to avoid making the rate limiting worse
            if (SlideshowApp.state.refreshIntervalId) {
                clearInterval(SlideshowApp.state.refreshIntervalId);
                SlideshowApp.state.refreshIntervalId = null;
            }
        }
    }

    function setupAutoRecoveryTimer() {
        clearAutoRecoveryTimer();

        console.log('Setting up 60-minute auto-recovery timer for rate limit');
        SlideshowApp.state.autoRecoveryTimerId = setTimeout(function() {
            console.log('Auto-recovery timer triggered - attempting retry');
            manualRetry();
        }, 60 * 60 * 1000); // 60 minutes
    }

    function clearAutoRecoveryTimer() {
        if (SlideshowApp.state.autoRecoveryTimerId) {
            clearTimeout(SlideshowApp.state.autoRecoveryTimerId);
            SlideshowApp.state.autoRecoveryTimerId = null;
        }
    }

    function showLoading() {
        SlideshowApp.elements.errorScreen.classList.add('hidden');
        SlideshowApp.elements.slideshowContainer.classList.add('hidden');
        SlideshowApp.elements.loadingScreen.classList.remove('hidden');
    }

    function hideLoading() {
        SlideshowApp.elements.loadingScreen.classList.add('hidden');
        SlideshowApp.elements.slideshowContainer.classList.remove('hidden');
    }

    function makeRequest(url, callback, method) {
        method = method || 'GET';
        var xhr = new XMLHttpRequest();
        xhr.open(method, url, true);
        xhr.onreadystatechange = function() {
            if (xhr.readyState === 4) {
                if (xhr.status === 200) {
                    try {
                        var data = JSON.parse(xhr.responseText);
                        callback(null, data);
                    } catch (e) {
                        callback(new Error('Invalid JSON response'));
                    }
                } else {
                    callback(new Error('Request failed: ' + xhr.status));
                }
            }
        };
        xhr.onerror = function() {
            callback(new Error('Network error'));
        };
        xhr.send();
    }

    function loadAlbumMetadata() {
        // Prevent additional requests if we're already in a rate limited state
        if (SlideshowApp.state.errorState &&
            (SlideshowApp.state.errorState.errorCode === 509 || SlideshowApp.state.errorState.errorCode === 429)) {
            console.log('Skipping metadata request - already rate limited');
            return;
        }

        var url = '/api/album/' + SlideshowApp.state.albumToken + '/metadata';

        makeRequest(url, function(error, data) {
            if (error) {
                console.error('Error loading metadata:', error);
                showError('Failed to connect to server. Please check your connection.', true);
                return;
            }

            if (data && data.metadata) {
                updateAlbumInfo(data.metadata);

                if (data.error) {
                    // Handle error state
                    handleErrorState(data);
                } else if (data.loading) {
                    // Still loading from iCloud, show progress
                    var message = data.fetchInProgress ?
                        'Loading photos from iCloud... (fetch in progress)' :
                        'Loading photos from iCloud...';
                    updateLoadingMessage(message);

                    // Use much longer intervals to avoid rate limiting
                    var retryInterval = data.fetchInProgress ? 15000 : 10000;
                    setTimeout(loadAlbumMetadata, retryInterval);
                } else {
                    // Metadata loaded, now try to get images
                    loadImages();
                }
            }
        });
    }

    function manualRetry() {
        console.log('Manual retry triggered, album token:', SlideshowApp.state.albumToken);
        clearAutoRecoveryTimer();
        SlideshowApp.state.errorState = null;
        SlideshowApp.state.isLoading = false;

        // Call the refresh endpoint to clear error states
        var refreshUrl = '/api/album/' + SlideshowApp.state.albumToken + '/refresh';
        console.log('Making refresh request to:', refreshUrl);

        showLoading();
        updateLoadingMessage('Retrying... Clearing error state and fetching fresh data.');

        makeRequest(refreshUrl, function(error, data) {
            if (error) {
                console.error('Refresh failed:', error);
                showError('Retry failed. Please check your connection.', true);
                return;
            }

            console.log('Refresh successful, restarting metadata load');
            // Start fresh metadata loading
            loadAlbumMetadata();
        }, 'POST');
    }

    function loadImages() {
        if (SlideshowApp.state.isLoading) return;

        SlideshowApp.state.isLoading = true;
        var url = '/api/album/' + SlideshowApp.state.albumToken + '/images';

        makeRequest(url, function(error, data) {
            SlideshowApp.state.isLoading = false;

            if (error) {
                console.error('Error loading images:', error);
                showError('Failed to connect to server. Please check your connection.', true);
                return;
            }

            if (data && data.metadata) {
                var previousImageCount = SlideshowApp.state.images.length;
                var newImages = data.images || [];
                var downloadInProgress = data.metadata.downloadInProgress;
                var totalExpected = data.metadata.totalImages || 0;

                // Update image list
                SlideshowApp.state.images = newImages;

                // Update recent image IDs for promotion logic
                if (data.metadata.recentImageIds) {
                    SlideshowApp.state.recentImageIds = data.metadata.recentImageIds;
                    console.log('📅 Recent images (last 30 days): ' + SlideshowApp.state.recentImageIds.length);
                }

                if (newImages.length === 0) {
                    // No images yet - still downloading
                    if (downloadInProgress) {
                        updateLoadingMessage('Downloading photos from iCloud... (0/' + totalExpected + ')');
                    } else {
                        showError('No photos found in this album.');
                        return;
                    }
                } else {
                    // We have some images!
                    var message = 'Loading photos: ' + newImages.length + '/' + totalExpected;
                    if (downloadInProgress) {
                        message += ' (downloading...)';
                        updateLoadingMessage(message);
                    } else {
                        // Download complete
                        SlideshowApp.state.downloadComplete = true;
                        console.log('✅ Download complete - ' + newImages.length + ' images loaded');
                    }

                    updateAlbumInfo(data.metadata);

                    // Start/update slideshow
                    if (previousImageCount === 0) {
                        // First batch - start slideshow
                        hideError();
                        hideLoading();
                        startSlideshow();
                    } else if (newImages.length > previousImageCount) {
                        // New images added - update slideshow
                        addNewImageElements(previousImageCount);
                        updateAlbumInfo(data.metadata);
                        console.log('Added ' + (newImages.length - previousImageCount) + ' new images');
                    }
                }

                // Mark download as complete if backend says so
                if (!downloadInProgress) {
                    SlideshowApp.state.downloadComplete = true;
                }
            }
        });
    }

    function startPolling() {
        // Poll for new images every few seconds while downloading
        if (SlideshowApp.state.pollingIntervalId) {
            clearInterval(SlideshowApp.state.pollingIntervalId);
        }

        SlideshowApp.state.pollingIntervalId = setInterval(function() {
            // Stop fast polling once download is complete
            if (SlideshowApp.state.downloadComplete) {
                console.log('✅ Download complete - stopping fast polling');
                clearInterval(SlideshowApp.state.pollingIntervalId);
                SlideshowApp.state.pollingIntervalId = null;

                // Start hourly refresh check
                startRefresh();
                return;
            }

            // Continue polling for new images
            loadImages();
        }, SlideshowApp.config.pollingInterval);

        console.log('Started fast polling every ' + (SlideshowApp.config.pollingInterval / 1000) + 's');
    }

    function startRefresh() {
        // Check for new photos periodically (hourly by default)
        if (SlideshowApp.state.refreshIntervalId) {
            clearInterval(SlideshowApp.state.refreshIntervalId);
        }

        SlideshowApp.state.refreshIntervalId = setInterval(function() {
            console.log('🔄 Hourly refresh - checking for new photos');

            // Force refresh from iCloud
            var refreshUrl = '/api/album/' + SlideshowApp.state.albumToken + '/refresh';

            makeRequest(refreshUrl, function(error, data) {
                if (error) {
                    console.error('Hourly refresh failed:', error);
                    return;
                }

                console.log('Hourly refresh completed - reloading images');

                // Reset download complete flag to resume polling
                SlideshowApp.state.downloadComplete = false;

                // Reload images
                loadImages();
                startPolling();
            }, 'POST');
        }, SlideshowApp.config.refreshInterval);

        var intervalMinutes = Math.round(
            SlideshowApp.config.refreshInterval / (60 * 1000)
        );
        console.log('Started refresh check (every ' + intervalMinutes + ' minutes)');
    }

    function loadMoreImages(limit, offset) {
        var url = '/api/album/' + SlideshowApp.state.albumToken + '/images?limit=' + limit + '&offset=' + offset;

        makeRequest(url, function(error, data) {
            if (!error && data && data.images) {
                var previousLength = SlideshowApp.state.images.length;

                // Append new images to existing array
                SlideshowApp.state.images = SlideshowApp.state.images.concat(data.images);
                updateAlbumInfo(data.metadata);

                // If slideshow is already running, add new image elements
                if (SlideshowApp.imageElements.length > 0) {
                    addNewImageElements(previousLength);
                }

                // Continue loading if there are more images
                if (data.metadata && data.metadata.totalImages > SlideshowApp.state.images.length) {
                    setTimeout(function() {
                        loadMoreImages(20, SlideshowApp.state.images.length);
                    }, 2000);
                }
            }
        });
    }

    function addNewImageElements(startIndex) {
        // Add new img elements for newly loaded images
        for (var i = startIndex; i < SlideshowApp.state.images.length; i++) {
            var imgElement = document.createElement('img');
            imgElement.className = 'slideshow-image loading';
            imgElement.alt = SlideshowApp.state.images[i].caption || 'Photo ' + (i + 1);
            imgElement.dataset.index = i;

            // Add loading and error handlers
            (function(index, img) {
                img.onload = function() {
                    img.classList.remove('loading');
                    console.log('New image loaded:', index);
                };
                img.onerror = function() {
                    img.classList.remove('loading');
                    img.classList.add('error');
                    console.error('Failed to load new image:', index);
                };
            })(i, imgElement);

            SlideshowApp.elements.imageSlider.appendChild(imgElement);
            SlideshowApp.imageElements.push(imgElement);
        }

        // Update photo counter
        SlideshowApp.elements.photoCounter.textContent =
            (SlideshowApp.state.currentIndex + 1) + ' / ' + SlideshowApp.state.images.length;
    }

    function updateLoadingMessage(message) {
        var loadingText = document.querySelector('.loading-text');
        if (loadingText) {
            loadingText.textContent = message;
        }
    }

    function updateAlbumInfo(metadata) {
        if (metadata) {
            SlideshowApp.elements.albumName.textContent = metadata.albumName || 'Photo Album';
            SlideshowApp.elements.photoCounter.textContent =
                (SlideshowApp.state.currentIndex + 1) + ' / ' + SlideshowApp.state.images.length;

            if (metadata.lastSynced) {
                var date = new Date(metadata.lastSynced);
                SlideshowApp.elements.lastSync.textContent = 'Updated: ' + date.toLocaleString();
            }
        }
    }

    function createImageElements() {
        // Clear existing images
        SlideshowApp.elements.imageSlider.innerHTML = '';
        SlideshowApp.imageElements = [];

        // Create img elements for all images
        for (var i = 0; i < SlideshowApp.state.images.length; i++) {
            var imgElement = document.createElement('img');
            imgElement.className = 'slideshow-image loading';
            imgElement.alt = SlideshowApp.state.images[i].caption || 'Photo ' + (i + 1);
            imgElement.dataset.index = i;

            // Add loading and error handlers
            (function(index, img) {
                img.onload = function() {
                    img.classList.remove('loading');
                    console.log('Image loaded:', index);
                };
                img.onerror = function() {
                    img.classList.remove('loading');
                    img.classList.add('error');
                    console.error('Failed to load image:', index);
                };
            })(i, imgElement);

            SlideshowApp.elements.imageSlider.appendChild(imgElement);
            SlideshowApp.imageElements.push(imgElement);
        }

        // Load images within the preload window
        loadImagesInWindow(0);
    }

    function loadImagesInWindow(centerIndex) {
        var windowStart = Math.max(0, centerIndex - SlideshowApp.state.preloadWindow);
        var windowEnd = Math.min(SlideshowApp.state.images.length - 1, centerIndex + SlideshowApp.state.preloadWindow);

        for (var i = windowStart; i <= windowEnd; i++) {
            var imgElement = SlideshowApp.imageElements[i];
            var imageData = SlideshowApp.state.images[i];

            // Only set src if not already set to avoid re-downloading
            if (imgElement && imageData && !imgElement.src) {
                // Use URL directly - it's either a cache filename path or iCloud CDN URL
                imgElement.src = imageData.url;
            }
        }
    }

    function slideToImage(index) {
        if (!SlideshowApp.state.images || SlideshowApp.state.images.length === 0) {
            return;
        }

        // Ensure index is within bounds
        index = Math.max(0, Math.min(index, SlideshowApp.state.images.length - 1));

        // Update slider position
        var translateX = -index * 100;
        SlideshowApp.elements.imageSlider.style.transform = 'translateX(' + translateX + '%)';

        // Load images in the new window
        loadImagesInWindow(index);

        // Update photo counter
        SlideshowApp.elements.photoCounter.textContent =
            (index + 1) + ' / ' + SlideshowApp.state.images.length;

        // Update photo info (caption, batch notes, date)
        updatePhotoInfo(index);
    }

    function updatePhotoInfo(index) {
        if (!SlideshowApp.state.images || index >= SlideshowApp.state.images.length) {
            return;
        }

        var currentPhoto = SlideshowApp.state.images[index];

        // Update photo caption
        if (currentPhoto.caption && currentPhoto.caption.trim()) {
            SlideshowApp.elements.photoCaption.textContent = currentPhoto.caption;
            SlideshowApp.elements.photoCaption.style.display = 'block';
        } else {
            SlideshowApp.elements.photoCaption.style.display = 'none';
        }

        // Update batch notes
        if (currentPhoto.batchNotes && currentPhoto.batchNotes.trim()) {
            SlideshowApp.elements.batchNotes.textContent = currentPhoto.batchNotes;
            SlideshowApp.elements.batchNotes.style.display = 'block';
        } else {
            SlideshowApp.elements.batchNotes.style.display = 'none';
        }

        // Update date (replace "last sync" with photo date)
        if (currentPhoto.dateCreated) {
            var photoDate = new Date(currentPhoto.dateCreated);
            var formattedDate = photoDate.getDate().toString().padStart(2, '0') + '.' +
                              (photoDate.getMonth() + 1).toString().padStart(2, '0') + '.' +
                              photoDate.getFullYear();
            SlideshowApp.elements.lastSync.textContent = formattedDate;
        } else {
            SlideshowApp.elements.lastSync.textContent = '';
        }
    }

    function nextImage() {
        if (SlideshowApp.state.images.length === 0) return;

        SlideshowApp.state.currentIndex = (SlideshowApp.state.currentIndex + 1) % SlideshowApp.state.images.length;
        slideToImage(SlideshowApp.state.currentIndex);
        resetProgress();
    }

    // Auto-advance with recent image promotion (20% chance)
    function nextImageWithPromotion() {
        if (SlideshowApp.state.images.length === 0) return;

        var recentIds = SlideshowApp.state.recentImageIds;
        var shouldPromote = recentIds.length > 0 && Math.random() < 0.2;

        if (shouldPromote) {
            // Pick a random recent image
            var randomRecentId = recentIds[Math.floor(Math.random() * recentIds.length)];

            // Find the index of this image
            var promotedIndex = -1;
            for (var i = 0; i < SlideshowApp.state.images.length; i++) {
                if (SlideshowApp.state.images[i].id === randomRecentId) {
                    promotedIndex = i;
                    break;
                }
            }

            if (promotedIndex >= 0) {
                console.log('🌟 Promoting recent image: ' + randomRecentId);
                // Show the promoted image but don't update currentIndex
                // This preserves the main sequence position
                slideToImage(promotedIndex);
                resetProgress();
                return;
            }
        }

        // Normal next image behavior
        SlideshowApp.state.currentIndex = (SlideshowApp.state.currentIndex + 1) % SlideshowApp.state.images.length;
        slideToImage(SlideshowApp.state.currentIndex);
        resetProgress();
    }

    function prevImage() {
        if (SlideshowApp.state.images.length === 0) return;

        SlideshowApp.state.currentIndex = SlideshowApp.state.currentIndex === 0
            ? SlideshowApp.state.images.length - 1
            : SlideshowApp.state.currentIndex - 1;
        slideToImage(SlideshowApp.state.currentIndex);
        resetProgress();
    }

    function togglePlayPause() {
        if (SlideshowApp.state.isPlaying) {
            pauseSlideshow();
        } else {
            resumeSlideshow();
        }
    }

    function pauseSlideshow() {
        SlideshowApp.state.isPlaying = false;
        if (SlideshowApp.state.intervalId) {
            clearInterval(SlideshowApp.state.intervalId);
            SlideshowApp.state.intervalId = null;
        }
        if (SlideshowApp.state.progressIntervalId) {
            clearInterval(SlideshowApp.state.progressIntervalId);
            SlideshowApp.state.progressIntervalId = null;
        }
        SlideshowApp.elements.playPauseButton.textContent = '▶️';
    }

    function resumeSlideshow() {
        SlideshowApp.state.isPlaying = true;
        startInterval();
        SlideshowApp.elements.playPauseButton.textContent = '⏸️';
    }

    function startInterval() {
        if (SlideshowApp.state.intervalId) {
            clearInterval(SlideshowApp.state.intervalId);
        }
        if (SlideshowApp.state.progressIntervalId) {
            clearInterval(SlideshowApp.state.progressIntervalId);
        }

        // Use promotion logic for auto-advance (manual nav uses nextImage/prevImage directly)
        SlideshowApp.state.intervalId = setInterval(nextImageWithPromotion, SlideshowApp.config.interval);
        startProgress();
    }

    function startProgress() {
        SlideshowApp.state.progressStartTime = Date.now();
        SlideshowApp.elements.progressFill.style.width = '0%';

        SlideshowApp.state.progressIntervalId = setInterval(function() {
            var elapsed = Date.now() - SlideshowApp.state.progressStartTime;
            var progress = Math.min((elapsed / SlideshowApp.config.interval) * 100, 100);
            SlideshowApp.elements.progressFill.style.width = progress + '%';
        }, 100);
    }

    function resetProgress() {
        if (SlideshowApp.state.isPlaying) {
            startProgress();
        }
    }

    function startSlideshow() {
        if (SlideshowApp.state.images.length === 0) return;

        // Create all image elements
        createImageElements();

        // Start at first image
        SlideshowApp.state.currentIndex = 0;
        slideToImage(0);

        if (SlideshowApp.state.isPlaying) {
            startInterval();
        }
    }

    function toggleFullscreen() {
        var elem = SlideshowApp.elements.slideshowContainer;

        if (document.fullscreenElement || document.webkitFullscreenElement ||
            document.mozFullScreenElement || document.msFullscreenElement) {

            if (document.exitFullscreen) {
                document.exitFullscreen();
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            } else if (document.mozCancelFullScreen) {
                document.mozCancelFullScreen();
            } else if (document.msExitFullscreen) {
                document.msExitFullscreen();
            }
        } else {
            if (elem.requestFullscreen) {
                elem.requestFullscreen();
            } else if (elem.webkitRequestFullscreen) {
                elem.webkitRequestFullscreen();
            } else if (elem.mozRequestFullScreen) {
                elem.mozRequestFullScreen();
            } else if (elem.msRequestFullscreen) {
                elem.msRequestFullscreen();
            }
        }
    }

    function updateClock() {
        if (!SlideshowApp.config.clock) return;

        var now = new Date();
        var timeString = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
        var dateString = now.toLocaleDateString([], {
            weekday: 'long',
            month: 'long',
            day: 'numeric'
        });

        SlideshowApp.elements.timeDisplay.textContent = timeString;
        SlideshowApp.elements.dateDisplay.textContent = dateString;
    }

    function loadWeather() {
        if (!SlideshowApp.config.weather) return;

        var url = '/api/album/' + SlideshowApp.state.albumToken + '/weather';

        makeRequest(url, function(error, data) {
            if (error || !data) {
                console.error('Error loading weather:', error);
                return;
            }

            SlideshowApp.elements.weatherTemp.textContent = data.temperature + '°C';
            SlideshowApp.elements.weatherLocation.textContent = data.location;

            if (data.icon) {
                SlideshowApp.elements.weatherIcon.textContent = getWeatherEmoji(data.icon);
            }
        });
    }

    function getWeatherEmoji(iconCode) {
        var emojiMap = {
            '01d': '☀️', '01n': '🌙',
            '02d': '⛅', '02n': '⛅',
            '03d': '☁️', '03n': '☁️',
            '04d': '☁️', '04n': '☁️',
            '09d': '🌧️', '09n': '🌧️',
            '10d': '🌦️', '10n': '🌦️',
            '11d': '⛈️', '11n': '⛈️',
            '13d': '🌨️', '13n': '🌨️',
            '50d': '🌫️', '50n': '🌫️'
        };
        return emojiMap[iconCode] || '🌤️';
    }

    function refreshImages() {
        console.log('Refreshing images...');
        SlideshowApp.state.isLoading = false; // Reset loading state
        loadAlbumMetadata();
        if (SlideshowApp.config.weather) {
            loadWeather();
        }
    }

    function bindEvents() {
        SlideshowApp.elements.retryButton.addEventListener('click', function() {
            console.log('Retry button clicked! Error state:', SlideshowApp.state.errorState);
            if (SlideshowApp.state.errorState) {
                console.log('Calling manualRetry()');
                manualRetry();
            } else {
                console.log('No error state, calling loadAlbumMetadata()');
                showLoading();
                SlideshowApp.state.isLoading = false; // Reset loading state
                loadAlbumMetadata();
            }
        });

        SlideshowApp.elements.prevButton.addEventListener('click', prevImage);
        SlideshowApp.elements.nextButton.addEventListener('click', nextImage);
        SlideshowApp.elements.playPauseButton.addEventListener('click', togglePlayPause);
        SlideshowApp.elements.fullscreenButton.addEventListener('click', toggleFullscreen);

        document.addEventListener('keydown', function(e) {
            switch(e.key || e.keyCode) {
                case 'ArrowLeft':
                case 37:
                    e.preventDefault();
                    prevImage();
                    break;
                case 'ArrowRight':
                case 39:
                    e.preventDefault();
                    nextImage();
                    break;
                case ' ':
                case 32:
                    e.preventDefault();
                    togglePlayPause();
                    break;
                case 'f':
                case 'F':
                case 70:
                    e.preventDefault();
                    toggleFullscreen();
                    break;
            }
        });

        document.addEventListener('touchstart', function(e) {
            SlideshowApp.state.touchStartX = e.touches[0].clientX;
            SlideshowApp.state.touchStartY = e.touches[0].clientY;
        });

        document.addEventListener('touchend', function(e) {
            if (!SlideshowApp.state.touchStartX || !SlideshowApp.state.touchStartY) {
                return;
            }

            var touchEndX = e.changedTouches[0].clientX;
            var touchEndY = e.changedTouches[0].clientY;
            var deltaX = SlideshowApp.state.touchStartX - touchEndX;
            var deltaY = SlideshowApp.state.touchStartY - touchEndY;

            if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 50) {
                if (deltaX > 0) {
                    nextImage();
                } else {
                    prevImage();
                }
            }

            SlideshowApp.state.touchStartX = 0;
            SlideshowApp.state.touchStartY = 0;
        });

        var controlsTimeout;
        var controlsVisible = false;

        function showControls() {
            SlideshowApp.elements.controls.classList.add('visible');
            controlsVisible = true;
            clearTimeout(controlsTimeout);
            controlsTimeout = setTimeout(function() {
                SlideshowApp.elements.controls.classList.remove('visible');
                controlsVisible = false;
            }, 3000);
        }

        function toggleControls() {
            if (controlsVisible) {
                SlideshowApp.elements.controls.classList.remove('visible');
                controlsVisible = false;
                clearTimeout(controlsTimeout);
            } else {
                showControls();
            }
        }

        // Show controls on mouse movement
        SlideshowApp.elements.slideshowContainer.addEventListener('mousemove', showControls);

        // Toggle controls when clicking outside control area
        SlideshowApp.elements.slideshowContainer.addEventListener('click', function(e) {
            if (!SlideshowApp.elements.controls.contains(e.target)) {
                toggleControls();
            }
        });

        // Prevent control toggle when clicking on controls themselves
        SlideshowApp.elements.controls.addEventListener('click', function(e) {
            e.stopPropagation();
            // Reset the auto-hide timer when interacting with controls
            showControls();
        });
    }

    function init() {
        SlideshowApp.state.albumToken = getAlbumToken();

        if (!SlideshowApp.state.albumToken) {
            showError('Invalid album URL');
            return;
        }

        parseConfig();
        initElements();
        bindEvents();

        if (SlideshowApp.config.clock) {
            SlideshowApp.elements.clockOverlay.classList.remove('hidden');
            updateClock();
            setInterval(updateClock, 1000);
        }

        if (SlideshowApp.config.weather) {
            SlideshowApp.elements.weatherOverlay.classList.remove('hidden');
            loadWeather();
        }

        if (SlideshowApp.config.fullscreen) {
            setTimeout(toggleFullscreen, 1000);
        }

        showLoading();

        // Start with initial load, then poll for more
        loadImages();
        startPolling();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();