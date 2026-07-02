import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
export class RoutineService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    data: {
      title: string;
      schedules: { time: string }[];
    },
  ) {
    return this.prisma.routineItem.create({
      data: {
        userId,
        title: data.title,
        schedules: {
          create: data.schedules.map((schedule) => ({
            time: schedule.time,
          })),
        },
      },
      include: {
        schedules: true,
      },
    });
  }

  async getUserRoutines(userId: string) {
    const routines = await this.prisma.routineItem.findMany({
      where: {
        userId,
        active: true,
      },
      include: {
        schedules: {
          orderBy: {
            time: 'asc',
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });

    return {
      routines,
    };
  }

  async update(userId: string, id: string, body: any) {
    const routine = await this.prisma.routineItem.findFirst({
      where: {
        id,
        userId,
      },
    });

    if (!routine) {
      throw new NotFoundException('Item de rotina não encontrado.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.routineItem.update({
        where: {
          id,
        },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
        },
      });

      if (body.schedules !== undefined) {
        await tx.routineSchedule.deleteMany({
          where: {
            routineId: id,
          },
        });

        await tx.routineSchedule.createMany({
          data: body.schedules.map((schedule) => ({
            routineId: id,
            time: schedule.time,
          })),
        });
      }

      return tx.routineItem.findUnique({
        where: {
          id,
        },
        include: {
          schedules: {
            orderBy: {
              time: 'asc',
            },
          },
        },
      });
    });
  }

  async remove(id: string) {
    return this.prisma.routineItem.update({
      where: { id },
      data: {
        active: false,
        deletedAt: new Date(),
      },
    });
  }
}

export default RoutineService;
