import z from "zod";

export const EventStatusEnum = z.enum(["PLANNED", "DONE", "CANCELLED"]);
export const EventPriorityEnum = z.enum(["LOW", "MEDIUM", "HIGH"]);

export const CreateEventSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().max(2000).optional(),
  start: z.coerce.date(),
  end: z.coerce.date(),
  location: z.string().trim().max(200).optional(),
  reminder: z.coerce.number().int().min(0).max(10080).optional(),
  status: EventStatusEnum.optional().default("PLANNED"),
  priority: EventPriorityEnum.optional().default("MEDIUM"),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
});

export const EditEventSchema = CreateEventSchema.partial().extend({
  status: EventStatusEnum.optional().default("PLANNED"),
  priority: EventPriorityEnum.optional().default("MEDIUM"),
});

export const FilterEventSchema = z.object({
  status: EventStatusEnum.optional(),
  priority: EventPriorityEnum.optional(),

  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),

  search: z.string().trim().max(100).optional(),
  pageNumber: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

export const RecentEventsQuerySchema = z.object({
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});

export type CreateEventInput = z.infer<typeof CreateEventSchema>;
export type FilterEventQuery = z.infer<typeof FilterEventSchema>;
export type EditEventInput = z.infer<typeof EditEventSchema>;
