import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { authMiddleware, AuthRequest } from '../middleware/auth';

const router = Router();

// Route autentikasi admin.
// Dipakai admin panel untuk login, menyimpan sesi JWT, dan cek identitas admin aktif.
// Alur end-to-end:
// AdminLogin (FE) -> POST /api/auth/login -> token JWT disimpan di authStore ->
// token dipakai AdminGuard + request protected endpoint.

type AdminLoginRow = {
    id: number;
    password: string;
    username: string;
};

async function findAdminForLogin(loginId: string): Promise<AdminLoginRow | null> {
    // Kompatibilitas: coba login lewat username dulu.
    try {
        const byUsername = await prisma.$queryRaw<AdminLoginRow[]>`
            SELECT id, password, username
            FROM admins
            WHERE username = ${loginId}
            LIMIT 1
        `;
        if (byUsername.length > 0) {
            return byUsername[0];
        }
    } catch (err: any) {
        const msg = String(err?.message || err);
        console.error('⚠️ [auth] Username lookup failed:', msg);
        // Jika skema lama/alternatif gagal di username, lanjut cek via email.
    }

    // Fallback: cari berdasarkan email agar form login fleksibel.
    try {
        const byEmail = await prisma.$queryRaw<Array<{ id: number; password: string; email: string }>>`
            SELECT id, password, email
            FROM admins
            WHERE email = ${loginId}
            LIMIT 1
        `;
        if (byEmail.length > 0) {
            return {
                id: byEmail[0].id,
                password: byEmail[0].password,
                username: byEmail[0].email,
            };
        }
    } catch (err: any) {
        const msg = String(err?.message || err);
        console.error('⚠️ [auth] Email lookup failed:', msg);
    }

    return null;
}

// Login admin:
// 1) validasi input,
// 2) cek user di DB,
// 3) verifikasi password hash,
// 4) kirim JWT untuk akses endpoint protected.
router.post('/login', async (req: Request, res: Response) => {
    console.log('🔵 [auth] POST /login handler called');
    console.log('   Body:', JSON.stringify(req.body).substring(0, 100));
    
    try {
        const { username, email, password } = req.body;
        const loginId = email || username;

        console.log('   Processing login for:', loginId);

        if (!loginId || !password) {
            console.log('   ❌ Missing credentials');
            res.status(400).json({
                success: false,
                message: 'Email dan password wajib diisi',
            });
            return;
        }

        console.log('   🔍 Looking up admin in database...');
        const admin = await findAdminForLogin(loginId);

        if (!admin) {
            console.log('   ❌ Admin not found');
            res.status(401).json({
                success: false,
                message: 'Email atau password salah',
            });
            return;
        }

        // bcrypt.compare memastikan password plaintext cocok dengan hash di database.
        const isPasswordValid = await bcrypt.compare(password, admin.password);

        if (!isPasswordValid) {
            res.status(401).json({
                success: false,
                message: 'Email atau password salah',
            });
            return;
        }

        // Token berlaku 24 jam dan dipakai frontend sebagai Bearer token.
        const secret = process.env.JWT_SECRET || 'fallback-secret';
        const token = jwt.sign({ adminId: admin.id }, secret, { expiresIn: '24h' });

        res.json({
            success: true,
            message: 'Login berhasil',
            data: {
                token,
                admin: {
                    id: admin.id,
                    username: admin.username,
                },
            },
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server',
        });
    }
});

// Endpoint profil admin aktif berdasarkan token.
// FE memanggil ini untuk validasi sesi saat buka halaman admin.
router.get('/me', authMiddleware as any, async (req: Request, res: Response) => {
    try {
        const adminId = (req as AuthRequest).adminId;
        let admin: { id: number; username: string; createdAt: Date } | null = null;

        try {
            const byUsername = await prisma.$queryRaw<Array<{ id: number; username: string; createdAt: Date }>>`
                SELECT id, username, createdAt
                FROM admins
                WHERE id = ${adminId}
                LIMIT 1
            `;
            admin = byUsername[0] ?? null;
        } catch (err: any) {
            console.error('⚠️ [auth/me] Username read failed:', String(err?.message || err));
        }

        if (!admin) {
            try {
                const byEmail = await prisma.$queryRaw<Array<{ id: number; email: string; createdAt: Date }>>`
                    SELECT id, email, createdAt
                    FROM admins
                    WHERE id = ${adminId}
                    LIMIT 1
                `;
                if (byEmail[0]) {
                    admin = {
                        id: byEmail[0].id,
                        username: byEmail[0].email,
                        createdAt: byEmail[0].createdAt,
                    };
                }
            } catch (err: any) {
                console.error('⚠️ [auth/me] Email read failed:', String(err?.message || err));
            }
        }

        if (!admin) {
            res.status(404).json({
                success: false,
                message: 'Admin tidak ditemukan',
            });
            return;
        }

        res.json({
            success: true,
            data: admin,
        });
    } catch (error) {
        console.error('Get me error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server',
        });
    }
});

console.log('✅ [auth] Router configured with routes: POST /login, GET /me');

export default router;
