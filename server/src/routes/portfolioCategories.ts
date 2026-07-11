import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authMiddleware, AuthRequest } from '../middleware/auth';

const router = Router();

// Route kategori portfolio.
// Kategori ini menjadi sumber tab/filter di halaman portfolio frontend.
// Alur end-to-end:
// AdminHome (kategori portfolio) -> endpoint /api/portfolio-categories -> tabel portfolio_categories ->
// Portfolio page (FE) membentuk tab/filter dinamis berdasarkan slug.

// Ambil seluruh kategori aktif untuk ditampilkan ke publik.
router.get('/', async (req: Request, res: Response) => {
    try {
        const categories = await prisma.portfolioCategory.findMany({
            where: { isActive: true },
            orderBy: { orderIndex: 'asc' },
        });

        res.json({
            success: true,
            data: categories,
        });
    } catch (error) {
        console.error('Get portfolio categories error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server',
        });
    }
});

// Ambil 1 kategori berdasarkan ID.
router.get('/:id', async (req: Request, res: Response) => {
    try {
        const id = Number(req.params.id);
        const category = await prisma.portfolioCategory.findUnique({
            where: { id },
        });

        if (!category) {
            res.status(404).json({
                success: false,
                message: 'Kategori portfolio tidak ditemukan',
            });
            return;
        }

        res.json({
            success: true,
            data: category,
        });
    } catch (error) {
        console.error('Get portfolio category error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server',
        });
    }
});

// Tambah kategori baru (hanya admin).
// Slug wajib unik karena dipakai sebagai identifier di FE dan content field.
router.post('/', authMiddleware as any, async (req: Request, res: Response) => {
    try {
        const { name, slug, description, tagExample, examplePhotoUrl, isActive, orderIndex } = req.body;

        if (!name || !slug || !description || !tagExample) {
            res.status(400).json({
                success: false,
                message: 'Nama, slug, deskripsi, dan tag wajib diisi',
            });
            return;
        }

        // Cegah konflik slug agar mapping kategori tetap konsisten.
        const existing = await prisma.portfolioCategory.findUnique({
            where: { slug },
        });

        if (existing) {
            res.status(400).json({
                success: false,
                message: 'Kategori dengan slug ini sudah ada',
            });
            return;
        }

        const category = await prisma.portfolioCategory.create({
            data: {
                name,
                slug,
                description,
                tagExample,
                examplePhotoUrl: examplePhotoUrl || null,
                isActive: isActive !== undefined ? isActive : true,
                orderIndex: orderIndex !== undefined ? orderIndex : 0,
            },
        });

        res.status(201).json({
            success: true,
            message: 'Kategori portfolio berhasil dibuat',
            data: category,
        });
    } catch (error) {
        console.error('Create portfolio category error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server',
        });
    }
});

// Update kategori (hanya admin).
router.put('/:id', authMiddleware as any, async (req: Request, res: Response) => {
    try {
        const id = Number(req.params.id);
        const { name, slug, description, tagExample, examplePhotoUrl, isActive, orderIndex } = req.body;

        const existing = await prisma.portfolioCategory.findUnique({
            where: { id },
        });

        if (!existing) {
            res.status(404).json({
                success: false,
                message: 'Kategori portfolio tidak ditemukan',
            });
            return;
        }

        // Jika slug diubah, validasi ulang agar tetap unik.
        if (slug && slug !== existing.slug) {
            const duplicate = await prisma.portfolioCategory.findUnique({
                where: { slug },
            });

            if (duplicate) {
                res.status(400).json({
                    success: false,
                    message: 'Kategori dengan slug ini sudah ada',
                });
                return;
            }
        }

        const category = await prisma.portfolioCategory.update({
            where: { id },
            data: {
                ...(name !== undefined && { name }),
                ...(slug !== undefined && { slug }),
                ...(description !== undefined && { description }),
                ...(tagExample !== undefined && { tagExample }),
                ...(examplePhotoUrl !== undefined && { examplePhotoUrl }),
                ...(isActive !== undefined && { isActive }),
                ...(orderIndex !== undefined && { orderIndex }),
            },
        });

        res.json({
            success: true,
            message: 'Kategori portfolio berhasil diperbarui',
            data: category,
        });
    } catch (error) {
        console.error('Update portfolio category error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server',
        });
    }
});

// Hapus kategori (hanya admin).
router.delete('/:id', authMiddleware as any, async (req: Request, res: Response) => {
    try {
        const id = Number(req.params.id);

        const existing = await prisma.portfolioCategory.findUnique({
            where: { id },
        });

        if (!existing) {
            res.status(404).json({
                success: false,
                message: 'Kategori portfolio tidak ditemukan',
            });
            return;
        }

        await prisma.portfolioCategory.delete({
            where: { id },
        });

        res.json({
            success: true,
            message: 'Kategori portfolio berhasil dihapus',
        });
    } catch (error) {
        console.error('Delete portfolio category error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server',
        });
    }
});

export default router;
