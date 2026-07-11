import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

// Titik masuk backend.
// File ini mengatur urutan alur request: middleware -> route API -> handler error.

// Load environment variables
dotenv.config();

console.log('🔄 [0/4] Loading environment variables...');
console.log('   DATABASE_URL exists:', !!process.env.DATABASE_URL);
console.log('   DATABASE_URL value:', process.env.DATABASE_URL ? '***SET***' : 'NOT SET');
console.log('   PORT env:', process.env.PORT);
console.log('   NODE_ENV:', process.env.NODE_ENV);

console.log('🔄 [1/4] Importing Prisma client...');
import prisma from './lib/prisma';
console.log('✅ Prisma imported (initialization may still be pending)');

console.log('🔄 [2/4] Initializing Express app...');
const app = express();
const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
console.log('   PORT parsed:', PORT);
console.log('   HOST:', HOST);

console.log('🔄 [3/4] Setting up CORS middleware...');

// CORS dipakai untuk membatasi domain frontend yang boleh akses API.
// Domain preview Vercel tetap diizinkan agar testing branch tidak terblokir.
const allowedOrigins = [
    'http://localhost:3000',
    'http://localhost:5173',
    'https://widymotretstudio.vercel.app',
    'https://widymotretstudio-git-be-fix-dimazs-projects.vercel.app',
    'https://www.widymotretstudio.com',
];

const corsOptions = {
    origin: function (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) {
        if (!origin || allowedOrigins.includes(origin) || origin?.includes('.vercel.app')) {
            callback(null, true);
        } else {
            // Return false instead of throwing an error to let CORS middleware handle it properly
            callback(null, false);
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors(corsOptions));
app.use(express.json());
app.options('*', cors(corsOptions));

// Lokasi penyimpanan upload dibuat konsisten antara local dan environment deploy.
const uploadDir = process.env.RAILWAY_VOLUME_MOUNT_PATH || 
                  process.env.UPLOAD_DIR || 
                  path.resolve(process.cwd(), 'server', 'uploads');

// Folder upload harus ada sebelum static file route dijalankan.
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}
console.log('📦 Upload storage path:', uploadDir);
console.log('📦 RAILWAY_VOLUME_MOUNT_PATH:', process.env.RAILWAY_VOLUME_MOUNT_PATH || '(not set)');
app.use('/uploads', express.static(uploadDir));

console.log('🔄 [4/4] Registering endpoints...');

// Endpoint health check untuk monitoring server (digunakan saat cek status deploy).
app.get('/', (req, res) => {
    console.log('📍 GET / called');
    process.stderr.write('📍 GET / called\n');
    res.set('Content-Type', 'application/json');
    res.write('{"status":"ok","message":"Widymotret API is running"}');
    res.end();
});

app.get('/api/health', (req, res) => {
    console.log('📍 GET /api/health called');
    process.stderr.write('📍 GET /api/health called\n');
    res.set('Content-Type', 'application/json');
    res.write('{"status":"ok","message":"Widymotret API is running"}');
    res.end();
});

// Semua modul route dipisah per domain fitur agar mudah maintenance.
console.log('🔄 [4a/4] Importing route modules...');
try {
    const authRoutes = require('./routes/auth').default;
    const contentRoutes = require('./routes/content').default;
    const packageRoutes = require('./routes/packages').default;
    const portfolioRoutes = require('./routes/portfolios').default;
    const portfolioCategoryRoutes = require('./routes/portfolioCategories').default;
    const uploadRoutes = require('./routes/upload').default;
    
    console.log('✅ Route modules imported');
    
    // Mount route per domain bisnis.
    // Struktur ini memudahkan frontend karena path API konsisten dan jelas.
    console.log('🔄 [4b/4] Mounting route handlers...');
    // Auth: login admin + verifikasi sesi.
    app.use('/api/auth', authRoutes);
    // Content: CMS sederhana (section-field-value) untuk teks/gambar dinamis.
    app.use('/api/content', contentRoutes);
    // Packages: sumber data pricelist dan halaman detail layanan.
    app.use('/api/packages', packageRoutes);
    // Portfolios: CRUD item galeri (opsi struktur portfolio item terpisah).
    app.use('/api/portfolios', portfolioRoutes);
    // Portfolio categories: metadata tab/filter portfolio di frontend.
    app.use('/api/portfolio-categories', portfolioCategoryRoutes);
    // Upload: endpoint upload media untuk kebutuhan admin panel.
    app.use('/api/upload', uploadRoutes);
    
    console.log('✅ Route handlers mounted:');
    console.log('   GET /');
    console.log('   GET /api/health');
    console.log('   POST /api/auth/login');
    console.log('   POST /api/auth/register');
    console.log('   GET /api/auth/me (protected)');
    console.log('   GET /api/content');
    console.log('   GET /api/packages');
    console.log('   GET /api/portfolios');
    console.log('   POST /api/upload');
} catch (err: any) {
    console.error('❌ Error importing routes:', err?.message);
    console.error('   Full error:', err);
    process.stderr.write('❌ Error importing routes: ' + (err?.message || String(err)) + '\n');
    // Don't exit, continue with just health check
}

// Log request dipakai untuk trace debugging endpoint yang dipanggil frontend.
app.use((req, res, next) => {
    console.log(`📨 ${req.method} ${req.path}`);
    process.stderr.write(`📨 ${req.method} ${req.path}\n`);
    next();
});

// Handler request yang tidak punya route.
app.use((req, res) => {
    console.log(`❌ 404: ${req.method} ${req.path}`);
    res.status(404).json({ status: 'error', message: 'Not found' });
});

// Error handler global agar response error tetap konsisten.
app.use((err: any, req: any, res: any, next: any) => {
    console.error('🚨 Error:', err?.message);
    res.status(500).json({ status: 'error', message: err?.message });
});

console.log('🔄 [5/6] Starting server initialization...');

// Inisialisasi startup: cek koneksi database sebelum server mulai menerima trafik.
async function startServer() {
    console.log('⏳ Waiting for Prisma database connection...');
    
    // Timeout mencegah proses startup menggantung terlalu lama saat DB bermasalah.
    const prismaTimeout = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Prisma connection timeout after 30 seconds')), 30000)
    );
    
    try {
        // Gunakan Promise.race supaya startup lebih aman terhadap latency koneksi.
        await Promise.race([
            prisma.$connect(),
            prismaTimeout
        ]);
        console.log('✅ Prisma database connection established');
    } catch (error: any) {
        console.error('❌ Failed to connect to database:', error?.message);
        console.error('   DATABASE_URL:', process.env.DATABASE_URL ? '***SET***' : 'NOT SET');
        // Server tetap dinyalakan agar endpoint health dan log tetap bisa dipantau.
        console.log('⚠️  Continuing without database for now...');
    }

    console.log('🔄 [6/6] Starting Express server...');
    console.log('   Calling app.listen on', HOST + ':' + PORT);

    // Mulai bind HTTP server ke host:port target.
    const server = app.listen(PORT, HOST, () => {
        const msg = `✅ Server running on http://${HOST}:${PORT}`;
        console.log('═══════════════════════════════════');
        console.log(msg);
        console.log(`📋 API Health: http://${HOST}:${PORT}/api/health`);
        console.log('═══════════════════════════════════');
        process.stderr.write('═══════════════════════════════════\n');
        process.stderr.write(msg + '\n');
        process.stderr.write(`📋 API Health: http://${HOST}:${PORT}/api/health\n`);
        process.stderr.write('═══════════════════════════════════\n');
    });

    // Menangkap error async yang lolos dari try/catch agar tidak silent fail.
    process.on('unhandledRejection', (reason) => {
        console.error('❌ Unhandled Rejection:', reason);
        process.stderr.write('❌ Unhandled Rejection: ' + String(reason) + '\n');
    });

    process.on('uncaughtException', (error) => {
        console.error('❌ Uncaught Exception:', error);
        process.stderr.write('❌ Uncaught Exception: ' + error.message + '\n');
        process.exit(1);
    });

    // Shutdown graceful agar koneksi DB dan socket ditutup rapi.
    process.on('SIGTERM', async () => {
        console.log('🛑 SIGTERM received, shutting down gracefully...');
        process.stderr.write('🛑 SIGTERM received, shutting down gracefully...\n');
        server.close(async () => {
            console.log('✅ Server closed');
            try {
                await prisma.$disconnect();
                console.log('✅ Database disconnected');
            } catch (err) {
                console.error('❌ Error disconnecting database:', err);
            }
            process.exit(0);
        });
    });

    process.on('SIGINT', async () => {
        console.log('🛑 SIGINT received, shutting down gracefully...');
        process.stderr.write('🛑 SIGINT received, shutting down gracefully...\n');
        server.close(async () => {
            console.log('✅ Server closed');
            try {
                await prisma.$disconnect();
                console.log('✅ Database disconnected');
            } catch (err) {
                console.error('❌ Error disconnecting database:', err);
            }
            process.exit(0);
        });
    });

    // Event error level server untuk membantu observability.
    server.on('error', (err: any) => {
        console.error('🚨 Server error:', err);
        process.stderr.write('🚨 Server error: ' + (err?.message || String(err)) + '\n');
    });

    server.on('clientError', (err: any) => {
        console.error('🚨 Client error:', err);
        process.stderr.write('🚨 Client error: ' + (err?.message || String(err)) + '\n');
    });

    console.log('✅ All event handlers ready');
    
    // Keepalive log: indikator periodik bahwa proses masih aktif.
    setInterval(() => {
        // Optionally log periodically
        const timestamp = new Date().toISOString();
        console.log('🟢 Server still alive:', timestamp);
    }, 30000);
}

// Start the server
console.log('⏳ Triggering async initialization...');
startServer().catch((err) => {
    console.error('❌ Failed to start server:', err);
    process.stderr.write('❌ Failed to start server: ' + (err?.message || String(err)) + '\n');
    process.exit(1);
});

console.log('═══════════════════════════════════');
