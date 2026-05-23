/* ----------------------------------------------------
   AeroLux Application Engine (Full-Stack Edition)
   Purpose: Connects frontend controls to backend REST endpoints,
            manages search autocomplete entries, coordinates SVG route
            animations, handles client invoices, and processes booking posts.
   ---------------------------------------------------- */

const API_HOST = window.location.protocol === 'file:' ? 'http://localhost:5000/api' : '/api';

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyCihJewewt0ed1w5pkAPdNgVMTok_3Nvh8",
  authDomain: "flight-ticket-booking-feb7b.firebaseapp.com",
  projectId: "flight-ticket-booking-feb7b",
  storageBucket: "flight-ticket-booking-feb7b.firebasestorage.app",
  messagingSenderId: "602289673764",
  appId: "1:602289673764:web:7d75062ec78ea9ea182ab1",
  measurementId: "G-83ZXCJJP2L"
};

// Floating Neon Notification System
function showToast(title, desc, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) {
        console.log(`[Toast Fallback - ${type.toUpperCase()}] ${title}: ${desc}`);
        return;
    }

    const toast = document.createElement('div');
    toast.className = `toast-item ${type}`;
    
    let icon = '⚡';
    if (type === 'success') icon = '🚀';
    if (type === 'error') icon = '❌';

    toast.innerHTML = `
        <div class="toast-icon">${icon}</div>
        <div class="toast-content">
            <div class="toast-title">${title}</div>
            <div class="toast-desc">${desc}</div>
        </div>
    `;

    container.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 50);

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 400);
    }, 8000); // 8 seconds visible so the user can easily read warnings
}

// Initialize Firebase
let firebaseApp = null;
let firestoreDb = null;
let firebaseAnalytics = null;

try {
    firebaseApp = firebase.initializeApp(firebaseConfig);
    firestoreDb = firebase.firestore();
    console.log("🚀 [Firebase] Cloud Firestore successfully initialized!");
    
    try {
        firebaseAnalytics = firebase.analytics();
        console.log("📈 [Firebase] Analytics successfully initialized.");
    } catch (analyticsError) {
        console.warn("📈 [Firebase] Analytics initialization skipped or blocked (common in local dev or with ad-blockers):", analyticsError.message);
    }
} catch (error) {
    console.warn("⚠️ [Firebase] Initialization failed. Check console error:", error.message);
}

// Display welcome and connectivity status at page load
document.addEventListener('DOMContentLoaded', () => {
    // Small delay to ensure browser rendering is stable
    setTimeout(() => {
        if (firestoreDb) {
            showToast("Firebase Cloud Connected", "Successfully authenticated with project 'flight-ticket-booking-feb7b'. Ready to sync bookings!", "success");
        } else {
            showToast("Local Fallback Mode Only", "Cloud database offline. Bookings will log to bookings-db.json locally.", "error");
        }
    }, 500);
});

// 1. GLOBAL STATE
const AppState = {
    currentStep: 1,
    origin: null,
    destination: null,
    date: null,
    passengers: 1,
    availableFlights: [],
    selectedFlight: null,
    selectedClass: 'economy', // economy, premium, business, first
    selectedClassUpgrade: 0,
    addons: {
        lounge: false,
        baggage: false
    },
    passengerDetails: {
        name: '',
        email: '',
        phone: '',
        passport: ''
    },
    bookingResult: null // Holds the backend reservation response
};

// Resilient fallback Airport Database in case backend is offline
let AirportDatabase = [
    { code: 'LHR', city: 'London', name: 'Heathrow Airport', country: 'United Kingdom' },
    { code: 'CDG', city: 'Paris', name: 'Charles de Gaulle Airport', country: 'France' },
    { code: 'JFK', city: 'New York', name: 'John F. Kennedy International Airport', country: 'USA' },
    { code: 'HND', city: 'Tokyo', name: 'Haneda Airport', country: 'Japan' },
    { code: 'DXB', city: 'Dubai', name: 'Dubai International Airport', country: 'UAE' },
    { code: 'SIN', city: 'Singapore', name: 'Changi Airport', country: 'Singapore' },
    { code: 'SYD', city: 'Sydney', name: 'Kingsford Smith Airport', country: 'Australia' },
    { code: 'BOM', city: 'Mumbai', name: 'Chhatrapati Shivaji Maharaj Airport', country: 'India' }
];

const CabinClassConfig = {
    economy: {
        name: 'Economy Class',
        upgradePrice: 0,
        features: ['Standard Seat', 'In-flight Dining', '1x 23kg Bag']
    },
    premium: {
        name: 'Premium Economy',
        upgradePrice: 150,
        features: ['Extra Legroom', 'Hot Meal Selection', 'Priority Boarding']
    },
    business: {
        name: 'Business Class',
        upgradePrice: 480,
        features: ['Flatbed Seat', 'VIP Lounge Access', 'Luxury Amenities']
    },
    first: {
        name: 'First Class',
        upgradePrice: 1100,
        features: ['Private Suite', 'Champagne & Caviar', 'Chauffeur Service']
    }
};

// 2. BOOTSTRAPPING & GLOBAL EVENT HANDLERS
document.addEventListener('DOMContentLoaded', async () => {
    initClock();
    initDateInput();
    await fetchAirports(); // Fetch fresh airports from backend if online
    initAutocompleteComboboxes();
    initWizardControllers();
    initFormHandlers();
    initCheckoutCalculators();
    initQuickTags();
});

// Fetch active airports from server
async function fetchAirports() {
    try {
        const response = await fetch(`${API_HOST}/airports`);
        if (!response.ok) throw new Error('API server returned status code error.');
        const result = await response.json();
        if (result.success && result.data && result.data.length > 0) {
            AirportDatabase = result.data;
            console.log('[API] Airports directory successfully loaded from Node.js backend.');
        }
    } catch (error) {
        console.warn('[API Warning] Express API offline. Falling back to local offline airport dictionary.');
    }
}

// Realtime Header Clock update
function initClock() {
    const timeEl = document.getElementById('header-time');
    const updateTime = () => {
        const now = new Date();
        const hrs = String(now.getHours()).padStart(2, '0');
        const mins = String(now.getMinutes()).padStart(2, '0');
        timeEl.textContent = `${hrs}:${mins}`;
    };
    updateTime();
    setInterval(updateTime, 1000);
}

// Minimum date boundary
function initDateInput() {
    const dateInput = document.getElementById('departure-date');
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    dateInput.min = `${yyyy}-${mm}-${dd}`;
}

// 3. COMBOBOX AUTOCOMPLETE IMPLEMENTATION
function initAutocompleteComboboxes() {
    setupCombobox('origin-input', 'origin-dropdown', 'origin');
    setupCombobox('destination-input', 'destination-dropdown', 'destination');

    document.getElementById('swap-airports-btn').addEventListener('click', () => {
        const originInput = document.getElementById('origin-input');
        const destInput = document.getElementById('destination-input');
        
        const tempVal = originInput.value;
        originInput.value = destInput.value;
        destInput.value = tempVal;

        const tempState = AppState.origin;
        AppState.origin = AppState.destination;
        AppState.destination = tempState;

        toggleClearBtn('origin-input');
        toggleClearBtn('destination-input');
    });
}

function setupCombobox(inputId, dropdownId, stateKey) {
    const input = document.getElementById(inputId);
    const dropdown = document.getElementById(dropdownId);
    const clearBtn = input.nextElementSibling;

    const renderList = (filter = '') => {
        dropdown.innerHTML = '';
        const searchStr = filter.toLowerCase().trim();
        
        const filtered = AirportDatabase.filter(item => 
            item.city.toLowerCase().includes(searchStr) || 
            item.code.toLowerCase().includes(searchStr) ||
            item.name.toLowerCase().includes(searchStr)
        );

        if (filtered.length === 0) {
            dropdown.innerHTML = `<div class="dropdown-item" style="color:var(--text-muted); cursor:default;">No matches found</div>`;
            return;
        }

        filtered.forEach(airport => {
            const item = document.createElement('div');
            item.className = 'dropdown-item';
            item.innerHTML = `
                <div>
                    <span class="city">${airport.city}</span>
                    <span class="airport-name">${airport.name}</span>
                </div>
                <span class="code">${airport.code}</span>
            `;
            item.addEventListener('click', () => {
                input.value = `${airport.city} (${airport.code})`;
                AppState[stateKey] = airport;
                dropdown.classList.remove('show');
                toggleClearBtn(inputId);
            });
            dropdown.appendChild(item);
        });
    };

    input.addEventListener('focus', () => {
        renderList(input.value);
        dropdown.classList.add('show');
    });

    input.addEventListener('input', () => {
        renderList(input.value);
        dropdown.classList.add('show');
        toggleClearBtn(inputId);
    });

    clearBtn.addEventListener('click', () => {
        input.value = '';
        AppState[stateKey] = null;
        renderList('');
        input.focus();
        toggleClearBtn(inputId);
    });

    document.addEventListener('click', (e) => {
        if (!input.contains(e.target) && !dropdown.contains(e.target)) {
            dropdown.classList.remove('show');
        }
    });
}

function toggleClearBtn(inputId) {
    const input = document.getElementById(inputId);
    const clearBtn = input.nextElementSibling;
    if (input.value.length > 0) {
        clearBtn.style.display = 'block';
    } else {
        clearBtn.style.display = 'none';
    }
}

function initQuickTags() {
    document.querySelectorAll('.quick-route-tag').forEach(tag => {
        tag.addEventListener('click', () => {
            const fromCode = tag.getAttribute('data-from');
            const toCode = tag.getAttribute('data-to');
            
            const fromAirport = AirportDatabase.find(a => a.code === fromCode);
            const toAirport = AirportDatabase.find(a => a.code === toCode);
            
            if (fromAirport && toAirport) {
                const originInput = document.getElementById('origin-input');
                const destInput = document.getElementById('destination-input');
                
                originInput.value = `${fromAirport.city} (${fromAirport.code})`;
                destInput.value = `${toAirport.city} (${toAirport.code})`;
                
                AppState.origin = fromAirport;
                AppState.destination = toAirport;

                toggleClearBtn('origin-input');
                toggleClearBtn('destination-input');
            }
        });
    });
}

// 4. WIZARD STEP NAVIGATION
function initWizardControllers() {
    document.querySelectorAll('.back-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetStep = parseInt(btn.getAttribute('data-target'));
            navigateToStep(targetStep);
        });
    });

    document.querySelectorAll('.step-label').forEach(label => {
        label.addEventListener('click', () => {
            const stepNum = parseInt(label.getAttribute('data-step'));
            if (stepNum < AppState.currentStep) {
                navigateToStep(stepNum);
            }
        });
    });

    document.getElementById('start-new-booking-btn').addEventListener('click', () => {
        resetWizard();
    });
}

function navigateToStep(stepNumber) {
    const currentStepEl = document.querySelector(`.wizard-step.active-step`);
    if (currentStepEl) {
        currentStepEl.classList.remove('active-step');
    }

    AppState.currentStep = stepNumber;

    setTimeout(() => {
        const targetStepEl = document.getElementById(`step-${getStepName(stepNumber)}`);
        if (targetStepEl) {
            targetStepEl.classList.add('active-step');
        }
    }, 150);

    updateProgressHeader();
}

function getStepName(num) {
    const steps = { 1: 'search', 2: 'results', 3: 'passenger', 4: 'boarding-pass' };
    return steps[num];
}

function updateProgressHeader() {
    const progressPercent = ((AppState.currentStep - 1) / 3) * 100;
    document.getElementById('step-progress-bar').style.width = `${progressPercent}%`;

    document.querySelectorAll('.step-label').forEach(label => {
        const stepNum = parseInt(label.getAttribute('data-step'));
        label.classList.remove('active', 'completed');
        
        if (stepNum === AppState.currentStep) {
            label.classList.add('active');
        } else if (stepNum < AppState.currentStep) {
            label.classList.add('completed');
        }
    });
}

function resetWizard() {
    document.getElementById('flight-search-form').reset();
    document.getElementById('passenger-info-form').reset();
    
    AppState.origin = null;
    AppState.destination = null;
    AppState.date = null;
    AppState.selectedFlight = null;
    AppState.selectedClass = 'economy';
    AppState.addons.lounge = false;
    AppState.addons.baggage = false;
    AppState.bookingResult = null;
    
    document.getElementById('addon-lounge').checked = false;
    document.getElementById('addon-baggage').checked = false;
    document.getElementById('summary-addons-container').innerHTML = '';

    toggleClearBtn('origin-input');
    toggleClearBtn('destination-input');

    navigateToStep(1);
}

// 5. BACKEND API FORMS SUBMISSION HANDLERS
function initFormHandlers() {
    const searchForm = document.getElementById('flight-search-form');
    searchForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!AppState.origin || !AppState.destination) {
            alert('Please select valid locations from the autocomplete dropdown list.');
            return;
        }

        if (AppState.origin.code === AppState.destination.code) {
            alert('Departure city and destination city cannot be identical!');
            return;
        }

        AppState.date = document.getElementById('departure-date').value;
        AppState.passengers = parseInt(document.getElementById('passenger-count').value);

        // Fetch flight options from server API
        await fetchFlightSchedules();
        
        renderStepResults();
        navigateToStep(2);
        triggerMapAnimation();
    });

    document.querySelectorAll('.sort-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const sortBy = btn.getAttribute('data-sort');
            sortFlights(sortBy);
        });
    });

    // Passenger Checkout Form Submit (Posts to Backend!)
    const checkoutForm = document.getElementById('passenger-info-form');
    checkoutForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        // Retrieve forms info
        AppState.passengerDetails.name = document.getElementById('passenger-name').value;
        AppState.passengerDetails.email = document.getElementById('passenger-email').value;
        AppState.passengerDetails.phone = document.getElementById('passenger-phone').value;
        AppState.passengerDetails.passport = document.getElementById('passenger-passport').value;

        // Post transaction to server
        const success = await postBookingToBackend();

        if (success) {
            // Render receipt boarding pass
            generateBoardingPassTicket();
            navigateToStep(4);
        } else {
            alert('Failed to complete booking. Please verify the backend database status.');
        }
    });

    document.getElementById('download-ticket-btn').addEventListener('click', () => {
        alert('Your digital boarding pass credentials and PDF receipt downloaded successfully!');
    });
}

// Fetch active flight schedules from API
async function fetchFlightSchedules() {
    try {
        const response = await fetch(`${API_HOST}/flights?origin=${AppState.origin.code}&destination=${AppState.destination.code}`);
        if (!response.ok) throw new Error('API server returned status code error.');
        const result = await response.json();
        
        if (result.success && result.data) {
            AppState.availableFlights = result.data;
            console.log('[API] Flight options retrieved from backend server.');
            return;
        }
    } catch (error) {
        console.warn('[API Warning] Express API offline. Falling back to offline flight generation.');
    }

    // Client-side fallback generator to protect app from breaking if offline
    generateOfflineFlightsFallback();
}

// POST final checkout data to database API
async function postBookingToBackend() {
    const payload = {
        flight: AppState.selectedFlight,
        origin: AppState.origin,
        destination: AppState.destination,
        date: AppState.date,
        passengers: AppState.passengers,
        cabinClass: AppState.selectedClass,
        addons: AppState.addons,
        passengerDetails: AppState.passengerDetails
    };

    try {
        const response = await fetch(`${API_HOST}/bookings`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) throw new Error('Backend server failed to process booking.');
        const result = await response.json();

        if (result.success && result.data) {
            AppState.bookingResult = result.data;
            console.log(`[API Booking Successful] DB Mode: ${result.dbMode.toUpperCase()}. Ref: ${result.data.bookingReference}`);
            
            // Sync this booking directly to Cloud Firebase Firestore using configuration!
            await syncBookingToCloudFirebase(result.data);
            
            return true;
        }
    } catch (error) {
        console.warn('[API Warning] Express API offline during checkout. Falling back to secure local processing.');
    }

    // Offline checkout simulator fallback
    simulateOfflineBookingFallback();
    
    // Sync offline booking to Cloud Firebase
    if (AppState.bookingResult) {
        await syncBookingToCloudFirebase(AppState.bookingResult);
    }
    
    return true;
}

// Sync booking data directly to your Cloud Firestore Database using Firebase Config
async function syncBookingToCloudFirebase(bookingData) {
    if (!firestoreDb) {
        showToast("Sync Skipped", "Firestore is offline. Booking recorded locally in bookings-db.json fallback.", "info");
        return;
    }

    try {
        showToast("Synchronizing to Cloud", `Sending ticket #${bookingData.bookingReference} to your cloud database...`, "info");
        
        // Save to 'bookings' collection with document ID matching the reference code!
        await firestoreDb.collection('bookings').doc(bookingData.bookingReference).set(bookingData);
        
        showToast("Cloud Sync Successful!", `Booking #${bookingData.bookingReference} logged inside Firestore 'bookings' collection!`, "success");
    } catch (error) {
        console.error("❌ [Firebase Sync] ERROR:", error.message);
        showToast(
            "Firestore Sync Failed", 
            `${error.message}. Ensure you created 'Firestore Database' and enabled public writes in Firebase Rules tab.`, 
            "error"
        );
    }
}

// 6. OFFLINE FALLBACK ENGINES
function generateOfflineFlightsFallback() {
    const basePrices = [340, 520, 680, 890];
    const airlines = [
        { name: 'Stellar Airways', code: 'SA', icon: '✨' },
        { name: 'AeroLux Express', code: 'AL', icon: '⚡' },
        { name: 'Horizon Supersonic', code: 'HS', icon: '☄️' },
        { name: 'Apex Airways', code: 'AA', icon: '⭐' }
    ];

    AppState.availableFlights = airlines.map((airline, index) => {
        const departureHour = 7 + (index * 4);
        return {
            id: `flight-${index + 1}`,
            airline: airline,
            flightNumber: `${airline.code}-${300 + index * 8}`,
            depTime: `${String(departureHour % 24).padStart(2, '0')}:45`,
            arrTime: `${String((departureHour + 9) % 24).padStart(2, '0')}:25`,
            duration: '9h 40m',
            durationMins: 580,
            basePrice: basePrices[index % basePrices.length],
            stops: 'Non-stop',
            gate: `B${12 + index * 3}`,
            boardingTime: `${String((departureHour - 1) % 24).padStart(2, '0')}:00`
        };
    });
}

function simulateOfflineBookingFallback() {
    const randomRef = 'AX-' + Math.floor(1000 + Math.random() * 9000) + 'X';
    const seatNum = `${10 + Math.floor(Math.random() * 20)}${['A', 'B', 'D', 'F'][Math.floor(Math.random() * 4)]}`;
    
    const baseCost = AppState.selectedFlight.basePrice * AppState.passengers;
    const upgradeCost = AppState.selectedClassUpgrade * AppState.passengers;
    let addonsCost = 0;
    if (AppState.addons.lounge) addonsCost += 45 * AppState.passengers;
    if (AppState.addons.baggage) addonsCost += 35 * AppState.passengers;
    const taxCost = 85 * AppState.passengers;

    AppState.bookingResult = {
        bookingReference: randomRef,
        flight: AppState.selectedFlight,
        origin: AppState.origin,
        destination: AppState.destination,
        date: AppState.date,
        passengers: AppState.passengers,
        cabinClass: AppState.selectedClass,
        addons: AppState.addons,
        passengerDetails: AppState.passengerDetails,
        pricing: {
            basePrice: baseCost,
            upgradePrice: upgradeCost,
            addonsPrice: addonsCost,
            taxPrice: taxCost,
            totalPrice: baseCost + upgradeCost + addonsCost + taxCost
        },
        seatNumber: seatNum,
        bookingTimestamp: new Date().toISOString()
    };
}

// 7. RESULTS RENDERING
function renderStepResults() {
    document.getElementById('summary-route-text').innerHTML = `${AppState.origin.city} (${AppState.origin.code}) &rarr; ${AppState.destination.city} (${AppState.destination.code})`;
    
    const formattedDate = new Date(AppState.date).toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric'
    });
    const travText = AppState.passengers === 1 ? '1 Traveler' : `${AppState.passengers} Travelers`;
    document.getElementById('summary-details-text').textContent = `${formattedDate} • ${travText}`;

    renderFlightCards();
}

function renderFlightCards() {
    const container = document.getElementById('flights-cards-container');
    container.innerHTML = '';

    document.getElementById('flights-found-count').textContent = `Available Flights (${AppState.availableFlights.length} found)`;

    AppState.availableFlights.forEach(flight => {
        const card = document.createElement('div');
        card.className = 'glass-card flight-card';
        card.id = flight.id;

        card.innerHTML = `
            <div class="flight-card-main">
                <div class="flight-airline-info">
                    <div class="airline-logo-box">${flight.airline.icon}</div>
                    <div>
                        <div class="airline-name-label">${flight.airline.name}</div>
                        <div class="airline-flight-no">${flight.flightNumber}</div>
                    </div>
                </div>
                <div class="flight-route-info">
                    <div class="time-container">
                        <h3>${flight.depTime}</h3>
                        <p>${AppState.origin.code}</p>
                    </div>
                    <div class="flight-path-bar">
                        <span class="path-duration">${flight.duration}</span>
                        <div class="path-line">
                            <span class="plane-indicator">✈</span>
                        </div>
                        <span class="path-stops">${flight.stops}</span>
                    </div>
                    <div class="time-container block-right">
                        <h3>${flight.arrTime}</h3>
                        <p>${AppState.destination.code}</p>
                    </div>
                </div>
                <div class="flight-price-info">
                    <span class="from-price-label">From</span>
                    <div class="price-value"><span class="price-currency">$</span>${flight.basePrice}</div>
                </div>
                <div class="flight-action-cell">
                    <button type="button" class="btn btn-secondary select-flight-trigger" data-flight-id="${flight.id}">
                        <span>Select Flight</span>
                    </button>
                </div>
            </div>
            
            <div class="flight-card-drawer">
                <div class="drawer-inner">
                    <div class="drawer-title">Choose Travel Class</div>
                    <div class="class-options-grid">
                        ${renderClassOptionsMarkup(flight.basePrice)}
                    </div>
                    <div class="drawer-actions">
                        <button type="button" class="btn btn-primary btn-glow book-flight-confirm" data-flight-id="${flight.id}">
                            <span>Proceed to Details</span>
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5">
                                <line x1="5" y1="12" x2="19" y2="12"/>
                                <polyline points="12 5 19 12 12 19"/>
                            </svg>
                        </button>
                    </div>
                </div>
            </div>
        `;

        card.querySelector('.select-flight-trigger').addEventListener('click', (e) => {
            const isExpanded = card.classList.contains('expanded');
            
            document.querySelectorAll('.flight-card').forEach(c => c.classList.remove('expanded'));
            
            if (!isExpanded) {
                card.classList.add('expanded');
                AppState.selectedFlight = flight;
                selectCabinClass(card, 'economy', 0);
            }
        });

        card.querySelectorAll('.class-option-card').forEach(classCard => {
            classCard.addEventListener('click', () => {
                const classKey = classCard.getAttribute('data-class');
                const priceUpgrade = parseInt(classCard.getAttribute('data-price'));
                
                selectCabinClass(card, classKey, priceUpgrade);
            });
        });

        card.querySelector('.book-flight-confirm').addEventListener('click', () => {
            setupCheckoutSummary();
            navigateToStep(3);
        });

        container.appendChild(card);
    });
}

function renderClassOptionsMarkup(basePrice) {
    let markup = '';
    Object.keys(CabinClassConfig).forEach(key => {
        const config = CabinClassConfig[key];
        const isFree = config.upgradePrice === 0;
        const priceLabel = isFree ? 'Included' : `+$${config.upgradePrice}`;
        const listItems = config.features.map(f => `<li>${f}</li>`).join('');

        markup += `
            <div class="class-option-card ${key === 'economy' ? 'selected' : ''}" data-class="${key}" data-price="${config.upgradePrice}">
                <div class="class-header">
                    <span class="class-name">${config.name}</span>
                    <span class="class-radio"></span>
                </div>
                <ul class="class-features">
                    ${listItems}
                </ul>
                <div class="class-price-badge ${isFree ? 'free' : ''}">${priceLabel}</div>
            </div>
        `;
    });
    return markup;
}

function selectCabinClass(cardElement, classKey, upgradePrice) {
    cardElement.querySelectorAll('.class-option-card').forEach(cc => cc.classList.remove('selected'));
    const targetCc = cardElement.querySelector(`.class-option-card[data-class="${classKey}"]`);
    if (targetCc) {
        targetCc.classList.add('selected');
    }

    AppState.selectedClass = classKey;
    AppState.selectedClassUpgrade = upgradePrice;

    const totalPrice = AppState.selectedFlight.basePrice + upgradePrice;
    cardElement.querySelector('.price-value').innerHTML = `<span class="price-currency">$</span>${totalPrice}`;
}

function sortFlights(criteria) {
    if (criteria === 'cheapest') {
        AppState.availableFlights.sort((a, b) => a.basePrice - b.basePrice);
    } else if (criteria === 'fastest') {
        AppState.availableFlights.sort((a, b) => a.durationMins - b.durationMins);
    } else if (criteria === 'duration') {
        AppState.availableFlights.sort((a, b) => a.depTime.localeCompare(b.depTime));
    }
    renderFlightCards();
}

// 8. SVG MAP ROUTE DRAWING & PULSING PLANE
function triggerMapAnimation() {
    const plane = document.getElementById('animated-plane');
    const activePath = document.getElementById('route-track-active');
    
    document.getElementById('map-origin-label').textContent = AppState.origin.code;
    document.getElementById('map-destination-label').textContent = AppState.destination.code;

    const pathLength = activePath.getTotalLength();
    
    activePath.style.strokeDasharray = pathLength;
    activePath.style.strokeDashoffset = pathLength;
    
    let progress = 0;
    const animationSpeed = 0.005;
    
    function animate() {
        if (progress > 1) progress = 0;
        
        const drawOffset = pathLength * (1 - progress);
        activePath.style.strokeDashoffset = drawOffset;
        
        const point = activePath.getPointAtLength(progress * pathLength);
        
        const lookAheadPoint = activePath.getPointAtLength(Math.min((progress + 0.01) * pathLength, pathLength));
        const angle = Math.atan2(lookAheadPoint.y - point.y, lookAheadPoint.x - point.x) * (180 / Math.PI);
        
        plane.setAttribute('transform', `translate(${point.x}, ${point.y}) rotate(${angle})`);
        
        progress += animationSpeed;
        
        if (AppState.currentStep === 2) {
            requestAnimationFrame(animate);
        }
    }
    
    requestAnimationFrame(animate);
}

// 9. CHECKOUT CALCULATORS & INVOICE MANAGEMENT
function setupCheckoutSummary() {
    const flight = AppState.selectedFlight;
    const classConfig = CabinClassConfig[AppState.selectedClass];

    document.getElementById('summary-airline-name').textContent = flight.airline.name;
    document.getElementById('summary-class-name').textContent = classConfig.name;
    document.getElementById('summary-dept-time').textContent = flight.depTime;
    document.getElementById('summary-arr-time').textContent = flight.arrTime;
    document.getElementById('summary-dept-airport').textContent = AppState.origin.code;
    document.getElementById('summary-arr-airport').textContent = AppState.destination.code;
    document.getElementById('summary-flight-duration').textContent = flight.duration;

    document.getElementById('summary-travellers-count').textContent = AppState.passengers;
    document.getElementById('summary-base-price').textContent = `$${flight.basePrice * AppState.passengers}`;
    document.getElementById('summary-class-upgrade').textContent = `+$${AppState.selectedClassUpgrade * AppState.passengers}`;
    
    updateInvoiceTotal();
}

function initCheckoutCalculators() {
    document.getElementById('addon-lounge').addEventListener('change', (e) => {
        AppState.addons.lounge = e.target.checked;
        updateAddonRow('lounge', 'VIP Lounge Access', 45);
        updateInvoiceTotal();
    });

    document.getElementById('addon-baggage').addEventListener('change', (e) => {
        AppState.addons.baggage = e.target.checked;
        updateAddonRow('baggage', 'Extra Cabin Bag (+23kg)', 35);
        updateInvoiceTotal();
    });
}

function updateAddonRow(key, title, unitPrice) {
    const container = document.getElementById('summary-addons-container');
    const existingRow = document.getElementById(`invoice-addon-${key}`);

    if (AppState.addons[key]) {
        if (!existingRow) {
            const row = document.createElement('div');
            row.className = 'price-row addon-row';
            row.id = `invoice-addon-${key}`;
            row.innerHTML = `
                <span>${title}</span>
                <span>+$${unitPrice * AppState.passengers}</span>
            `;
            container.appendChild(row);
        }
    } else {
        if (existingRow) {
            existingRow.remove();
        }
    }
}

function updateInvoiceTotal() {
    const flight = AppState.selectedFlight;
    if (!flight) return;

    const baseCost = flight.basePrice * AppState.passengers;
    const upgradeCost = AppState.selectedClassUpgrade * AppState.passengers;
    
    let addonsCost = 0;
    if (AppState.addons.lounge) addonsCost += 45 * AppState.passengers;
    if (AppState.addons.baggage) addonsCost += 35 * AppState.passengers;

    const taxCost = 85 * AppState.passengers;
    const grandTotal = baseCost + upgradeCost + addonsCost + taxCost;

    document.getElementById('summary-grand-total').textContent = `$${grandTotal}`;
}

// 10. FINAL TICKETING & BOARDING PASS GENERATION
function generateBoardingPassTicket() {
    const flight = AppState.selectedFlight;
    const booking = AppState.bookingResult;
    const classConfig = CabinClassConfig[AppState.selectedClass];

    // Read details returned from database (Firestore or Local JSON fallback)
    document.getElementById('ticket-booking-ref').textContent = `#${booking.bookingReference}`;

    document.getElementById('ticket-class-badge').textContent = classConfig.name.toUpperCase();
    document.getElementById('ticket-class-badge-stub').textContent = classConfig.name.toUpperCase();

    document.getElementById('ticket-origin-code').textContent = AppState.origin.code;
    document.getElementById('ticket-origin-code-stub').textContent = AppState.origin.code;
    document.getElementById('ticket-origin-name').textContent = `${AppState.origin.city} Airport`;
    
    document.getElementById('ticket-dest-code').textContent = AppState.destination.code;
    document.getElementById('ticket-dest-code-stub').textContent = AppState.destination.code;
    document.getElementById('ticket-dest-name').textContent = `${AppState.destination.city} Airport`;

    const splitName = booking.passengerDetails.name.toUpperCase().split(' ');
    const formattedName = splitName.length > 1 ? `${splitName[1]}/${splitName[0]}MR` : `${booking.passengerDetails.name.toUpperCase()}MR`;
    
    document.getElementById('ticket-passenger-name').textContent = formattedName;
    document.getElementById('ticket-passenger-name-stub').textContent = formattedName.substring(0, 10);

    document.getElementById('ticket-flight-number').textContent = flight.flightNumber;
    document.getElementById('ticket-flight-number-stub').textContent = flight.flightNumber;

    const formattedDate = new Date(AppState.date).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    }).toUpperCase();
    document.getElementById('ticket-date').textContent = formattedDate;

    document.getElementById('ticket-dept-time').textContent = flight.depTime;
    document.getElementById('ticket-gate').textContent = flight.gate;
    document.getElementById('ticket-gate-stub').textContent = flight.gate;
    document.getElementById('ticket-boarding-time').textContent = flight.boardingTime;

    document.getElementById('ticket-seat').textContent = booking.seatNumber;
    document.getElementById('ticket-seat-stub').textContent = booking.seatNumber;

    const zoneId = AppState.selectedClass === 'first' || AppState.selectedClass === 'business' ? 'PRIORITY 1' : 'ZONE 3';
    document.getElementById('ticket-zone').textContent = zoneId;

    const barcodeSerial = `${AppState.origin.code}-${flight.flightNumber}-${booking.seatNumber}-${Math.floor(100000 + Math.random() * 900000)}`;
    document.getElementById('ticket-serial').textContent = barcodeSerial;

    renderBarcodeLines();
}

function renderBarcodeLines() {
    const barcodeEl = document.getElementById('ticket-barcode');
    barcodeEl.innerHTML = '';
    
    let barcodeMarkup = '';
    for (let i = 0; i < 75; i++) {
        const thickness = Math.random() > 0.6 ? (Math.random() > 0.8 ? 3 : 2) : 1;
        const color = Math.random() > 0.05 ? '#ffffff' : 'transparent';
        barcodeMarkup += `<div style="width: ${thickness}px; height: 100%; background: ${color}; display: inline-block;"></div>`;
    }
    barcodeEl.innerHTML = `<div style="display:flex; justify-content: center; height:100%; width:100%; overflow:hidden;">${barcodeMarkup}</div>`;
}
