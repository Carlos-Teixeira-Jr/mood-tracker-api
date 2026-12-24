import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Request,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { PrismaService } from './prisma/prisma.service';
import CheckinService from './checkin/checkin.service';

type Tx = Prisma.TransactionClient;
function required(value: unknown): string {
  if (typeof value !== 'string' || !value.trim())
    throw new BadRequestException();
  return value.trim();
}

@Controller('sync')
@UseGuards(JwtAuthGuard)
export class SyncController {
  constructor(
    private db: PrismaService,
    private checkins: CheckinService,
  ) {}

  private async profile(tx: Tx, id: string) {
    const user = await tx.user.findFirst({
      where: { id, isActive: true, deletedAt: null },
      select: { id: true, name: true, email: true },
    });
    if (!user) throw new UnauthorizedException();
    return user;
  }

  @Get()
  snapshot(@Request() req) {
    const userId = req.user.userId;
    return this.db.$transaction(
      async (tx) => {
        const profile = await this.profile(tx, userId);
        const where = { userId, active: true, deletedAt: null };
        const medications = await tx.medication.findMany({
          where,
          orderBy: { createdAt: 'asc' },
        });
        const routines = await tx.routineItem.findMany({
          where,
          include: { schedules: { orderBy: { time: 'asc' } } },
          orderBy: { createdAt: 'asc' },
        });
        const checkins = await tx.checkin.findMany({
          where: { userId, deletedAt: null },
          include: {
            mood: true,
            sleep: true,
            medicationLogs: true,
            routineLogs: true,
          },
          orderBy: { date: 'asc' },
        });
        return { profile, medications, routines, checkins };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  @Post()
  push(@Request() req, @Body() op: any) {
    const userId = req.user.userId;
    if (
      op?.userId !== userId ||
      typeof op.id !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(op.id)
    )
      throw new BadRequestException();
    return this.db.$transaction(async (tx) => {
      await this.profile(tx, userId);
      const receipt = await tx.syncReceipt.createMany({
        data: [{ userId, id: op.id }],
        skipDuplicates: true,
      });
      if (!receipt.count) return { id: op.id };
      const b = op.data;
      if (!b || typeof b !== 'object') throw new BadRequestException();
      switch (op.kind) {
        case 'profile':
          await tx.user.update({
            where: { id: userId },
            data: { name: required(b.name) },
          });
          break;
        case 'checkin': {
          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(b.date) ||
            !b.mood ||
            !Array.isArray(b.medications) ||
            !Array.isArray(b.routines)
          )
            throw new BadRequestException();
          const meds = b.medications.map((x) => required(x.medicationId));
          const routines = b.routines.map((x) => required(x.routineId));
          if (
            (await tx.medication.count({
              where: { userId, id: { in: meds } },
            })) !== meds.length ||
            (await tx.routineItem.count({
              where: { userId, id: { in: routines } },
            })) !== routines.length
          )
            throw new BadRequestException();
          await this.checkins.create(userId, b, tx);
          break;
        }
        case 'medication.create':
          await tx.medication.create({
            data: {
              id: op.id,
              userId,
              name: required(b.name),
              dosage: b.dosage,
            },
          });
          break;
        case 'medication.update':
        case 'medication.delete':
          await tx.medication.update({
            where: { id: required(op.target), userId },
            data:
              op.kind === 'medication.delete'
                ? { active: false, deletedAt: new Date() }
                : {
                    name: b.name === undefined ? undefined : required(b.name),
                    dosage: b.dosage,
                    active: b.active,
                  },
          });
          break;
        case 'routine.create':
          await tx.routineItem.create({
            data: {
              id: op.id,
              userId,
              title: required(b.title),
              schedules: {
                create: b.schedules.map((x) => ({ time: required(x.time) })),
              },
            },
          });
          break;
        case 'routine.update':
          await tx.routineItem.update({
            where: { id: required(op.target), userId },
            data: {
              title: b.title === undefined ? undefined : required(b.title),
              active: b.active,
              schedules: b.schedules
                ? {
                    deleteMany: {},
                    create: b.schedules.map((x) => ({
                      time: required(x.time),
                    })),
                  }
                : undefined,
            },
          });
          break;
        default:
          throw new BadRequestException();
      }
      return { id: op.id };
    });
  }
}
