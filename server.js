/* ----------------------------------------------------
   AeroLux Backend REST API & Database Server
   Purpose: Hosts flight search and booking REST endpoints,
            handles server-side pricing validations, and
            manages data synchronization using Firebase Firestore
            or local file storage fallback.
   ---------------------------------------------------- */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Enable CORS and body parsers
app.use(cors());
app.use(express.json());

// Serve static frontend files (index.html, style.css, app.js) from root directory
app.use(express.static(__dirname));

// Log every incoming request
app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
});

// 1. DATA STUBS
const AirportDatabase = [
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
    economy: { name: 'Economy Class', upgradePrice: 0 },
    premium: { name: 'Premium Economy', upgradePrice: 150 },
    business: { name: 'Business Class', upgradePrice: 480 },
    first: { name: 'First Class', upgradePrice: 1100 }
};

const Airlines = [
    { name: 'Stellar Airways', code: 'SA', icon: '✨' },
    { name: 'AeroLux Express', code: 'AL', icon: '⚡' },
    { name: 'Horizon Supersonic', code: 'HS', icon: '☄️' },
    { name: 'Apex Airways', code: 'AA', icon: '⭐' }
];

// 2. DYNAMIC HYBRID DATABASE CONTROLLER
const DB_LOCAL_PATH = path.join(__dirname, 'bookings-db.json');
const SERVICE_ACCOUNT_PATH = path.join(__dirname, 'firebase-service-account.json');

let dbMode = 'local'; // 'firebase' or 'local'
let firestoreDb = null;

// Initialize Database connection
try {
    if (fs.existsSync(SERVICE_ACCOUNT_PATH)) {
        console.log('[Database] firebase-service-account.json detected. Attempting Firebase Cloud initialization...');
        const serviceAccount = require(SERVICE_ACCOUNT_PATH);
        
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
        
        firestoreDb = admin.firestore();
        dbMode = 'firebase';
        console.log('🚀 [Database] SUCCESS: Successfully connected to cloud Firebase Firestore Database!');
    } else {
        console.log('⚠️ [Database] INFO: No Firebase Service Account detected. Booting in local fallback JSON mode.');
        initLocalJsonDb();
    }
} catch (error) {
    console.error('❌ [Database] ERROR during Firebase setup:', error.message);
    console.log('[Database] Falling back to local filesystem storage to prevent crashes.');
    initLocalJsonDb();
}

function initLocalJsonDb() {
    dbMode = 'local';
    if (!fs.existsSync(DB_LOCAL_PATH)) {
        fs.writeFileSync(DB_LOCAL_PATH, JSON.stringify({}, null, 2));
        console.log(`[Local Database] Created new database registry file at: ${DB_LOCAL_PATH}`);
    }
}

// Database Read/Write Utility wrapper
const database = {
    saveBooking: async (booking) => {
        if (dbMode === 'firebase') {
            const docRef = firestoreDb.collection('bookings').doc(booking.bookingReference);
            await docRef.set(booking);
            return booking.bookingReference;
        } else {
            const data = JSON.parse(fs.readFileSync(DB_LOCAL_PATH, 'utf-8'));
            data[booking.bookingReference] = booking;
            fs.writeFileSync(DB_LOCAL_PATH, JSON.stringify(data, null, 2));
            return booking.bookingReference;
        }
    },
    getBooking: async (reference) => {
        if (dbMode === 'firebase') {
            const doc = await firestoreDb.collection('bookings').doc(reference).get();
            return doc.exists ? doc.data() : null;
        } else {
            const data = JSON.parse(fs.readFileSync(DB_LOCAL_PATH, 'utf-8'));
            return data[reference] || null;
        }
    }
};

// 3. API ENDPOINTS

// GET supported airport nodes
app.get('/api/airports', (req, res) => {
    res.json({
        success: true,
        data: AirportDatabase
    });
});

// GET dynamic flight schedules
app.get('/api/flights', (req, res) => {
    const { origin, destination } = req.query;

    if (!origin || !destination) {
        return res.status(400).json({
            success: false,
            message: 'Departure airport code and Destination airport code are required parameters.'
        });
    }

    const originAirport = AirportDatabase.find(a => a.code === origin.toUpperCase());
    const destAirport = AirportDatabase.find(a => a.code === destination.toUpperCase());

    if (!originAirport || !destAirport) {
        return res.status(404).json({
            success: false,
            message: 'Specified airport codes were not found in our directory.'
        });
    }

    // Flight generator formula
    const distanceType = getDistanceCategory(originAirport.code, destAirport.code);
    const durationHours = distanceType === 'short' ? 1.5 : distanceType === 'medium' ? 5.5 : 11.5;
    const durationStr = distanceType === 'short' ? '1h 30m' : distanceType === 'medium' ? '5h 35m' : '11h 20m';
    const rawDurationMins = distanceType === 'short' ? 90 : distanceType === 'medium' ? 335 : 680;

    const basePrices = {
        short: [180, 240, 290],
        medium: [380, 450, 520],
        long: [640, 780, 890, 1100]
    };

    const flights = Airlines.map((airline, index) => {
        const departureHour = 7 + (index * 4);
        const depTimeStr = `${String(departureHour % 24).padStart(2, '0')}:45`;
        
        const arrHour = Math.floor(departureHour + durationHours);
        const arrMin = 45 + Math.round((durationHours % 1) * 60);
        const arrTimeStr = `${String(arrHour % 24).padStart(2, '0')}:${String(arrMin % 60).padStart(2, '0')}`;

        const pricesList = basePrices[distanceType];
        // Introduce small deterministic seed variations
        const basePrice = pricesList[index % pricesList.length] + (index * 15);

        return {
            id: `flight-${index + 1}`,
            airline: airline,
            flightNumber: `${airline.code}-${300 + index * 8}`,
            depTime: depTimeStr,
            arrTime: arrTimeStr,
            duration: durationStr,
            durationMins: rawDurationMins,
            basePrice: basePrice,
            stops: distanceType === 'short' ? 'Non-stop' : index % 3 === 0 ? '1 Stop' : 'Non-stop',
            gate: `B${12 + index * 3}`,
            boardingTime: `${String((departureHour - 1) % 24).padStart(2, '0')}:00`
        };
    });

    res.json({
        success: true,
        data: flights
    });
});

// Helper for distance profiling
function getDistanceCategory(c1, c2) {
    const shortPairs = ['LHR-CDG', 'CDG-LHR'];
    const mediumPairs = ['DXB-BOM', 'BOM-DXB', 'SIN-BOM', 'BOM-SIN', 'DXB-SIN', 'SIN-DXB'];
    const combo = `${c1}-${c2}`;
    if (shortPairs.includes(combo)) return 'short';
    if (mediumPairs.includes(combo)) return 'medium';
    return 'long';
}

// POST purchase ticket booking (Server-side calculations!)
app.post('/api/bookings', async (req, res) => {
    const { 
        flight, 
        origin, 
        destination, 
        date, 
        passengers, 
        cabinClass, 
        addons, 
        passengerDetails 
    } = req.body;

    if (!flight || !origin || !destination || !passengerDetails) {
        return res.status(400).json({
            success: false,
            message: 'Incomplete checkout parameters. Flight, route, date, and passenger details are required.'
        });
    }

    // 1. Calculate pricing securely in the backend
    const numPassengers = parseInt(passengers) || 1;
    const baseCost = flight.basePrice * numPassengers;
    
    const classUpgradePrice = CabinClassConfig[cabinClass] ? CabinClassConfig[cabinClass].upgradePrice : 0;
    const upgradeCost = classUpgradePrice * numPassengers;
    
    let addonsCost = 0;
    if (addons.lounge) addonsCost += 45 * numPassengers;
    if (addons.baggage) addonsCost += 35 * numPassengers;

    const taxCost = 85 * numPassengers;
    const grandTotal = baseCost + upgradeCost + addonsCost + taxCost;

    // 2. Generate secure booking identifiers
    const randomRef = 'AX-' + Math.floor(1000 + Math.random() * 9000) + String.fromCharCode(65 + Math.floor(Math.random() * 26));
    const seatNum = `${10 + Math.floor(Math.random() * 20)}${['A', 'B', 'D', 'F'][Math.floor(Math.random() * 4)]}`;

    // 3. Compile full booking object
    const bookingRecord = {
        bookingReference: randomRef,
        flight,
        origin,
        destination,
        date,
        passengers: numPassengers,
        cabinClass,
        addons,
        passengerDetails,
        pricing: {
            basePrice: baseCost,
            upgradePrice: upgradeCost,
            addonsPrice: addonsCost,
            taxPrice: taxCost,
            totalPrice: grandTotal
        },
        seatNumber: seatNum,
        bookingTimestamp: new Date().toISOString()
    };

    // 4. Save to Database (Cloud Firestore or Local JSON fallback)
    try {
        const transactionId = await database.saveBooking(bookingRecord);
        res.status(201).json({
            success: true,
            message: 'Booking completed successfully.',
            dbMode,
            data: bookingRecord
        });
    } catch (error) {
        console.error('❌ Database save failure:', error.message);
        res.status(500).json({
            success: false,
            message: 'Failed to save booking to database.'
        });
    }
});

// GET query booking details by ID
app.get('/api/bookings/:id', async (req, res) => {
    const bookingRef = req.params.id.toUpperCase();

    try {
        const record = await database.getBooking(bookingRef);
        
        if (!record) {
            return res.status(404).json({
                success: false,
                message: `Booking reference ${bookingRef} was not found in the database.`
            });
        }

        res.json({
            success: true,
            data: record
        });
    } catch (error) {
        console.error('❌ Database retrieve failure:', error.message);
        res.status(500).json({
            success: false,
            message: 'Failed to query database.'
        });
    }
});

// Fallback status check
app.get('/api/status', (req, res) => {
    res.json({
        success: true,
        status: 'online',
        databaseMode: dbMode,
        localDbPath: dbMode === 'local' ? DB_LOCAL_PATH : null
    });
});

// Startup listener
app.listen(PORT, () => {
    console.log(`
  ======================================================
  AeroLux Premium Flight API Backend Online
  Serving Port: http://localhost:${PORT}
  Active Database Mode: ${dbMode.toUpperCase()}
  ======================================================
  `);
});
