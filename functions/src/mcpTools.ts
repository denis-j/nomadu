/**
 * What an MCP client (ChatGPT, Claude) can do with a Nomadu account.
 *
 * Every tool is one agent API route under a name a model understands, so
 * this file is a table and the behaviour lives in agent.ts. The input
 * schemas are the ones the OpenAPI spec publishes.
 */

import type { ApiReply } from './agent';
import { openapi } from './openapi';

export const SCOPES = {
  read: 'nomadu.read',
  plan: 'nomadu.plan',
  timeline: 'nomadu.timeline',
} as const;
export type Scope = (typeof SCOPES)[keyof typeof SCOPES];
export const ALL_SCOPES: Scope[] = Object.values(SCOPES);

type Json = Record<string, unknown>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ObjectSchema extends Json {
  type: 'object';
  properties: Record<string, Json>;
  required?: string[];
  additionalProperties: false;
}

export interface Tool {
  name: string;
  title: string;
  description: string;
  scope: Scope;
  method: Method;
  /** `{name}` is filled from the argument of that name. */
  path: string;
  /** Arguments sent as the query string; the rest go into the body. */
  query: string[];
  destructive: boolean;
  inputSchema: ObjectSchema;
}

// ─── Schemas ─────────────────────────────────────────────────────────────────

const schemas = openapi().components.schemas as unknown as Record<string, Json>;

/** `$ref`s written out (a tool's schema stands alone) and examples left out. */
function inline(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inline);
  if (!value || typeof value !== 'object') return value;
  const node = value as Json;
  if (typeof node.$ref === 'string') return inline(schemas[node.$ref.split('/').pop()!]);
  return Object.fromEntries(Object.entries(node).filter(([k]) => k !== 'example').map(([k, v]) => [k, inline(v)]));
}

function fieldsOf(name: string, without: string[] = []): Record<string, Json> {
  const fields = (inline(schemas[name]) as { properties: Record<string, Json> }).properties;
  return Object.fromEntries(Object.entries(fields).filter(([k]) => !without.includes(k)));
}

const id = (description: string): Json => ({ type: 'string', pattern: ID_PATTERN, description });
const day = (description: string): Json => ({ type: 'string', format: 'date', description });

/**
 * Ids go into a path. Anything but these characters could name a different
 * route than the one the tool, and the scope checked for it, stands for.
 */
const ID_PATTERN = '^[A-Za-z0-9_-]{1,128}$';
const ID = new RegExp(ID_PATTERN);

const planId = id('The id of the trip plan, from list_trip_plans');
const stopId = id('The id of the stop, from the trip plan');
const optionId = id('The id of the option, from get_accommodation_plan');
const activityId = id('The id of the activity, from list_activities');
const expenseId = id('The id of the expense, from list_expenses');
const stayId = id('The id of the stay, from list_stays');

const stayFields = fieldsOf('StayInput');
const stayUpdateFields = fieldsOf('StayUpdate');
const activityFields = fieldsOf('ActivityInput', ['sort_order']);
const expenseFields = fieldsOf('ExpenseInput', ['source', 'receipt_document_id']);
const optionFields = fieldsOf('AccommodationOptionInput');
const stops: Json = { type: 'array', minItems: 1, maxItems: 60, items: inline(schemas.StopInput) as Json };
const title: Json = { type: 'string', minLength: 1, maxLength: 80, description: 'Name of the trip' };

function tool(
  name: string,
  label: string,
  scope: Scope,
  route: `${Method} /${string}`,
  description: string,
  properties: Record<string, Json> = {},
  { required = [], query = [], destructive }: { required?: string[]; query?: string[]; destructive?: boolean } = {},
): Tool {
  const [method, path] = route.split(' ') as [Method, string];
  const inPath = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  return {
    name, title: label, description, scope, method, path, query,
    // Changing or removing what is there; adding something is not.
    destructive: destructive ?? (method !== 'GET' && method !== 'POST'),
    inputSchema: { type: 'object', properties, required: [...inPath, ...required], additionalProperties: false },
  };
}

const { read, plan, timeline } = SCOPES;
const ACC = '/journeys/{plan_id}/stops/{stop_id}/accommodation' as const;

export const TOOLS: Tool[] = [
  // ── Reading ──
  tool('get_profile', 'Look up profile', read, 'GET /me',
    'Use this when you need the user\'s citizenship, whether they have a fixed residence, or how much travel history there is.'),
  tool('list_stays', 'Look up past stays', read, 'GET /trips',
    'Use this when the user asks where they were and when. Returns tracked stays with city, country, dates and days. A stay without an end date is still going on. Planned travel is in list_trip_plans.',
    { from: day('Only stays that end on or after this day'), to: day('Only stays that start on or before this day') }, { query: ['from', 'to'] }),
  tool('get_travel_stats', 'Count travel days', read, 'GET /stats',
    'Use this when the user asks how many days they were away, or how many countries and cities they visited, in one year or in all.',
    { year: { type: 'integer', minimum: 1900, maximum: 2200, description: 'Leave out for all time' } }, { query: ['year'] }),
  tool('get_visa_status', 'Check visa days', read, 'GET /visa',
    'Use this when the user asks how many visa days they have used or left in a country. Informational; tell the user to confirm with the authorities before relying on it.'),
  tool('get_tax_status', 'Check tax residency days', read, 'GET /tax',
    'Use this when the user asks how close they are to a tax residency threshold this year. Counts days only; it is not tax advice.'),
  tool('list_trip_plans', 'Look up trip plans', read, 'GET /journeys',
    'Use this when the user asks about upcoming or planned trips, or when you need the id of a plan, a stop or a traveller.'),
  tool('get_trip_plan', 'Look up one trip plan', read, 'GET /journeys/{plan_id}',
    'Use this when you know the plan and need its current stops, dates and travellers.', { plan_id: planId }),
  tool('list_accommodation_plans', 'Look up accommodation plans', read, 'GET /accommodations',
    'Use this when the user asks which stops still need a place to stay, or where they are staying across trips.',
    { journey_id: id('Only this trip plan'), status: inline(schemas.AccommodationStatus) as Json }, { query: ['journey_id', 'status'] }),
  tool('get_accommodation_plan', 'Look up a stop\'s accommodation', read, `GET ${ACC}`,
    'Use this when you need one stop\'s accommodation: requirements, saved options, the selected one and the booking.', { plan_id: planId, stop_id: stopId }),
  tool('list_activities', 'Look up activities', read, 'GET /journeys/{plan_id}/activities',
    'Use this when the user asks what they want to do or have booked on a planned trip.',
    { plan_id: planId, stop: id('Only this stop') }, { query: ['stop'] }),
  tool('list_expenses', 'Look up trip expenses', read, 'GET /journeys/{plan_id}/expenses',
    'Use this when the user asks what a trip cost or who owes whom. Returns the expenses, totals per currency, balances and the payments that settle them.',
    { plan_id: planId, stop: id('Only this stop') }, { query: ['stop'] }),

  // ── Planning ──
  tool('create_trip_plan', 'Create a trip plan', plan, 'POST /journeys',
    'Use this when the user wants a new trip saved in Nomadu. Only the first stop needs a start date; later stops follow on. Give each stop days or an end date.',
    { title, stops }, { required: ['title', 'stops'] }),
  tool('update_trip_plan', 'Change a trip plan', plan, 'PATCH /journeys/{plan_id}',
    'Use this when the user wants to rename a plan or change its stops. "stops" replaces the whole list: read the plan first and send every stop that should stay. A stop left out loses its accommodation plan.',
    { plan_id: planId, title, stops }),
  tool('delete_trip_plan', 'Delete a trip plan', plan, 'DELETE /journeys/{plan_id}',
    'Use this only when the user asked to delete this plan. Its accommodation plans, activities and expenses go with it.', { plan_id: planId }),
  tool('save_accommodation_plan', 'Save accommodation needs', plan, `PUT ${ACC}`,
    'Use this when the user says what they need at a stop: dates, budget, area, amenities, or that no place is needed. Creates the plan or changes the fields sent.',
    { plan_id: planId, stop_id: stopId, ...fieldsOf('AccommodationInput') }),
  tool('add_accommodation_option', 'Save a place to stay', plan, `POST ${ACC}/options`,
    'Use this when the user wants a place that was found saved for a stop. It only saves the place, it does not book it.',
    { plan_id: planId, stop_id: stopId, ...optionFields }, { required: ['name'] }),
  tool('update_accommodation_option', 'Change a saved place', plan, `PATCH ${ACC}/options/{option_id}`,
    'Use this to correct the details of a saved place. Send only what changes.',
    { plan_id: planId, stop_id: stopId, option_id: optionId, ...optionFields }),
  tool('delete_accommodation_option', 'Remove a saved place', plan, `DELETE ${ACC}/options/{option_id}`,
    'Use this when the user no longer wants a saved place in the list.', { plan_id: planId, stop_id: stopId, option_id: optionId }),
  tool('select_accommodation_option', 'Mark the chosen place', plan, `POST ${ACC}/options/{option_id}/select`,
    'Use this after the user has decided which saved place they want. It does not book it.',
    { plan_id: planId, stop_id: stopId, option_id: optionId }, { destructive: true }),
  tool('save_booking_details', 'Save booking details', plan, `PUT ${ACC}/booking`,
    'Use this after the user has booked a place themselves and wants the details kept. Never put payment details, passwords or door codes in any field.',
    { plan_id: planId, stop_id: stopId, ...fieldsOf('AccommodationBooking') }),
  tool('add_activity', 'Add an activity', plan, 'POST /journeys/{plan_id}/activities',
    'Use this when the user wants a restaurant, sight, tour or other thing to do saved on a trip. Leave out stop_id when it is unclear which stop it belongs to.',
    { plan_id: planId, ...activityFields }, { required: ['title'] }),
  tool('update_activity', 'Change an activity', plan, 'PATCH /journeys/{plan_id}/activities/{activity_id}',
    'Use this to change an activity, mark it booked or done, or move it to another stop. Send only what changes.',
    { plan_id: planId, activity_id: activityId, ...activityFields }),
  tool('delete_activity', 'Delete an activity', plan, 'DELETE /journeys/{plan_id}/activities/{activity_id}',
    'Use this when the user wants an activity removed.', { plan_id: planId, activity_id: activityId }),
  tool('add_expense', 'Add an expense', plan, 'POST /journeys/{plan_id}/expenses',
    'Use this when the user tells you what they or a fellow traveller paid on a trip. Left out, the split is equal among everyone. It records the expense, it moves no money.',
    { plan_id: planId, ...expenseFields }, { required: ['title', 'amount', 'currency'] }),
  tool('update_expense', 'Change an expense', plan, 'PATCH /journeys/{plan_id}/expenses/{expense_id}',
    'Use this to correct an expense. Send only what changes; a new amount scales the split.',
    { plan_id: planId, expense_id: expenseId, ...expenseFields }),
  tool('delete_expense', 'Delete an expense', plan, 'DELETE /journeys/{plan_id}/expenses/{expense_id}',
    'Use this when the user wants an expense removed.', { plan_id: planId, expense_id: expenseId }),

  // ── The timeline ──
  tool('add_stay', 'Add a past stay', timeline, 'POST /trips',
    'Use this when the user wants a past stay added that tracking missed. It changes their visa and tax day counts, so confirm the exact dates first.',
    stayFields, { required: ['city', 'start_date', 'end_date'] }),
  tool('update_stay', 'Correct a past stay', timeline, 'PATCH /trips/{stay_id}',
    'Use this when the user wants the dates or place of a tracked stay corrected. It changes their visa and tax day counts, so confirm the exact dates first. Send only what changes; a stay that is still going on stays open unless you send an end_date.',
    { stay_id: stayId, ...stayUpdateFields }),
  tool('delete_stay', 'Delete a past stay', timeline, 'DELETE /trips/{stay_id}',
    'Use this only when the user asked to delete this stay. It changes their visa and tax day counts.', { stay_id: stayId }),
];

/** How a tool is listed to a client. */
export function describeTool(t: Tool) {
  const securitySchemes = [{ type: 'oauth2', scopes: [t.scope] }];
  return {
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: {
      title: t.title,
      readOnlyHint: t.method === 'GET',
      destructiveHint: t.destructive,
      idempotentHint: t.method !== 'POST',
      // Everything stays inside the user's own Nomadu account.
      openWorldHint: false,
    },
    securitySchemes,
    _meta: { securitySchemes },
  };
}

export interface ApiCall {
  method: Method;
  path: string;
  query: Record<string, string>;
  body: Json;
}

/** The API request a tool call stands for, or a sentence on what is wrong with it. */
export function toApiCall(t: Tool, args: Json): ApiCall | string {
  const known = t.inputSchema.properties;
  const unknown = Object.keys(args).find((k) => !Object.hasOwn(known, k));
  if (unknown) return `Unknown argument "${unknown}".`;
  const missing = t.inputSchema.required?.find((k) => args[k] === undefined);
  if (missing) return `"${missing}" is required.`;

  const rest = { ...args };
  let bad = '';
  const path = t.path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = rest[name];
    delete rest[name];
    if (typeof value === 'string' && ID.test(value)) return value;
    bad ||= name;
    return '';
  });
  if (bad) return `"${bad}" is not a valid id.`;

  const query: Record<string, string> = {};
  for (const name of t.query) {
    if (rest[name] !== undefined && rest[name] !== null) query[name] = String(rest[name]);
    delete rest[name];
  }
  return { method: t.method, path, query, body: rest };
}

/** An API reply as a tool result: the data twice, as the spec asks, or the error in words. */
export function toToolResult(reply: ApiReply) {
  if (reply.status >= 400) {
    const message = (reply.body.error as { message?: string } | undefined)?.message ?? 'Something went wrong.';
    return errorResult(message);
  }
  return { content: [{ type: 'text' as const, text: JSON.stringify(reply.body) }], structuredContent: reply.body };
}

export function errorResult(message: string, meta?: Json) {
  return { isError: true, content: [{ type: 'text' as const, text: message }], ...(meta && { _meta: meta }) };
}
