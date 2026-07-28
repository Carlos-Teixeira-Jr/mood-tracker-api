import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';

@Injectable()
class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  private getStartDateByPeriod(todayDate: Date, period: string) {
    const startDate = new Date(todayDate);

    if (period === 'day') {
      return startDate;
    }

    if (period === 'week') {
      /**
       * Considera segunda-feira como início da semana.
       *
       * getDay():
       * domingo = 0
       * segunda = 1
       * ...
       * sábado = 6
       */
      const dayOfWeek = startDate.getUTCDay();
      const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

      startDate.setUTCDate(startDate.getUTCDate() - daysSinceMonday);

      return startDate;
    }

    if (period === 'month') {
      startDate.setUTCDate(1);

      return startDate;
    }

    if (period === 'all') {
      return null;
    }

    // Fallback: semana atual
    const dayOfWeek = startDate.getUTCDay();
    const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

    startDate.setUTCDate(startDate.getUTCDate() - daysSinceMonday);

    return startDate;
  }

  private getPeriodDays(
    startDate: Date | null,
    todayDate: Date,
    checkins: any[],
  ) {
    if (!startDate) {
      return checkins.length || 1;
    }

    const diffMs = todayDate.getTime() - startDate.getTime();

    return Math.floor(diffMs / 1000 / 60 / 60 / 24) + 1;
  }

  private getDateRange(startDate: Date, endDate: Date) {
    const dates: Date[] = [];
    const current = new Date(startDate);

    while (current <= endDate) {
      dates.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }

    return dates;
  }

  private percentage(done: number, expected: number) {
    if (!expected) return null;
    return Number(((done / expected) * 100).toFixed(1));
  }

  private average(values: number[]) {
    if (!values.length) return null;

    return Number(
      (values.reduce((sum, item) => sum + item, 0) / values.length).toFixed(1),
    );
  }

  async getDashboard(userId: string, period = 'week') {
    const today = this.getLocalDateString();
    const todayDate = new Date(`${today}T12:00:00.000Z`);

    const startDate = this.getStartDateByPeriod(todayDate, period);

    const checkins = await this.prisma.checkin.findMany({
      where: {
        userId,
        ...(startDate
          ? {
              date: {
                gte: startDate,
                lte: todayDate,
              },
            }
          : {}),
      },
      orderBy: {
        date: 'asc',
      },
      include: {
        mood: true,
        sleep: true,
        medicationLogs: true,
        routineLogs: true,
      },
    });

    const todayCheckin = checkins.find(
      (item) => this.toDateString(item.date) === today,
    );

    const activeMedications = await this.prisma.medication.count({
      where: {
        userId,
        active: true,
      },
    });

    const activeRoutines = await this.prisma.routineItem.count({
      where: {
        userId,
        active: true,
      },
    });

    const moodValues = checkins
      .map((item) => item.mood?.score)
      .filter((value): value is number => typeof value === 'number');

    const sleepValues = checkins
      .map((item) => item.sleep?.hours)
      .filter((value): value is number => typeof value === 'number');

    const periodDays = this.getPeriodDays(startDate, todayDate, checkins);

    const checkinsInPeriod = checkins.length;

    const medicationsTakenInPeriod = checkins.reduce(
      (sum, item) => sum + item.medicationLogs.length,
      0,
    );

    const routinesCompletedInPeriod = checkins.reduce(
      (sum, item) => sum + item.routineLogs.length,
      0,
    );

    /**
     * A expectativa considera todos os dias decorridos entre
     * o início do período e o dia atual.
     *
     * Dias futuros não entram no cálculo.
     * Dias sem check-in entram como zero realizações.
     */
    const medicationsExpectedInPeriod = activeMedications * periodDays;

    const routinesExpectedInPeriod = activeRoutines * periodDays;

    /**
     * Cobertura mostra quantos dias do período tiveram check-in.
     */
    const checkinCoverageRate = this.percentage(checkinsInPeriod, periodDays);

    const checkinsByDate = new Map(
      checkins.map((item) => [this.toDateString(item.date), item]),
    );

    /**
     * Para week/month/day:
     * monta todos os dias do período, inclusive dias sem check-in.
     *
     * Para all:
     * usa apenas os dias que possuem check-in, pois não existe um início fixo.
     */
    const chartDates = startDate
      ? this.getDateRange(startDate, todayDate)
      : checkins.map((item) => item.date);

    return {
      today: {
        date: today,
        hasCheckin: !!todayCheckin,
        mood: todayCheckin?.mood ?? null,
        sleep: todayCheckin?.sleep ?? null,
        medicationsTaken: todayCheckin?.medicationLogs.length ?? 0,
        routinesCompleted: todayCheckin?.routineLogs.length ?? 0,
      },

      summary: {
        averageMood: this.average(moodValues),
        averageSleepHours: this.average(sleepValues),

        periodDays,
        checkinsInPeriod,
        checkinCoverageRate,

        activeMedications,
        activeRoutines,

        medications: {
          taken: medicationsTakenInPeriod,
          expected: medicationsExpectedInPeriod,
          rate: this.percentage(
            medicationsTakenInPeriod,
            medicationsExpectedInPeriod,
          ),
        },

        routines: {
          completed: routinesCompletedInPeriod,
          expected: routinesExpectedInPeriod,
          rate: this.percentage(
            routinesCompletedInPeriod,
            routinesExpectedInPeriod,
          ),
        },
      },

      charts: {
        moodLast7Days: chartDates.map((date) => {
          const dateString = this.toDateString(date);
          const checkin = checkinsByDate.get(dateString);

          return {
            date: dateString,
            hasCheckin: !!checkin,
            score: checkin?.mood?.score ?? null,
            anxiety: checkin?.mood?.anxiety ?? null,
            energy: checkin?.mood?.energy ?? null,
            irritability: checkin?.mood?.irritability ?? null,
          };
        }),

        sleepLast7Days: chartDates.map((date) => {
          const dateString = this.toDateString(date);
          const checkin = checkinsByDate.get(dateString);

          return {
            date: dateString,
            hasCheckin: !!checkin,
            hours: checkin?.sleep?.hours ?? null,
            quality: checkin?.sleep?.quality ?? null,
          };
        }),
      },
    };
  }

  private getLocalDateString() {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  private toDateString(date: Date) {
    return date.toISOString().split('T')[0];
  }
}

export default DashboardService;
