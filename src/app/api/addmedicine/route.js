import { initiMongoose } from '@/lib/mongodb';
import Medicine from '@/models/schema';
import { NextResponse } from 'next/server';

const MAX_LENGTH = {
  name: 200,
  group: 100,
  description: 2000,
  shelfNumber: 50,
  supplier: 200,
  imageUrl: 2048,
};

const LABELS = {
  name: 'Name',
  group: 'Group',
  description: 'Description',
  manufacturingDate: 'Manufacturing date',
  expirationDate: 'Expiration date',
  quantityInStock: 'Quantity in stock',
  shelfNumber: 'Shelf number',
  supplier: 'Supplier',
  barcodeEAN_13: 'EAN-13 barcode',
  barcodeUPC_A: 'UPC-A barcode',
  imageUrl: 'Image URL',
};

const isBlank = (value) => value === undefined || value === null || value === '';

// Parses a "YYYY-MM-DD" (or full ISO) string; returns null if it is not a real calendar date
const parseDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // Reject dates the engine rolls over, e.g. 2024-02-31 -> 2024-03-02
  if (value.length === 10 && date.toISOString().slice(0, 10) !== value) return null;
  return date;
};

// Checks the request body and returns { errors, value }, where value holds the cleaned fields
const validateMedicine = (body) => {
  const errors = {};
  const value = {};

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: { body: 'Request body must be a JSON object.' }, value };
  }

  // Text fields: must be strings (this also blocks query-operator objects such as { $ne: null })
  const text = (field, required) => {
    const raw = body[field];
    if (isBlank(raw)) {
      if (required) errors[field] = `${LABELS[field]} is required.`;
      else value[field] = '';
      return;
    }
    if (typeof raw !== 'string') {
      errors[field] = `${LABELS[field]} must be text.`;
      return;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      if (required) errors[field] = `${LABELS[field]} is required.`;
      else value[field] = '';
      return;
    }
    if (trimmed.length > MAX_LENGTH[field]) {
      errors[field] = `${LABELS[field]} must be at most ${MAX_LENGTH[field]} characters.`;
      return;
    }
    value[field] = trimmed;
  };

  text('name', true);
  text('group', true);
  text('description', true);
  text('shelfNumber', true);
  text('supplier', false);

  // Dates
  for (const field of ['manufacturingDate', 'expirationDate']) {
    if (isBlank(body[field])) {
      errors[field] = `${LABELS[field]} is required.`;
      continue;
    }
    const date = parseDate(body[field]);
    if (!date) {
      errors[field] = `${LABELS[field]} must be a valid date (YYYY-MM-DD).`;
      continue;
    }
    value[field] = date;
  }
  if (value.manufacturingDate && value.expirationDate && value.expirationDate <= value.manufacturingDate) {
    errors.expirationDate = 'Expiration date must be after the manufacturing date.';
  }

  // Quantity: the form sends it as a string, so accept "10" as well as 10
  const rawQuantity = body.quantityInStock;
  if (isBlank(rawQuantity)) {
    errors.quantityInStock = `${LABELS.quantityInStock} is required.`;
  } else {
    const quantity =
      typeof rawQuantity === 'number'
        ? rawQuantity
        : typeof rawQuantity === 'string' && /^\d+$/.test(rawQuantity.trim())
          ? Number(rawQuantity.trim())
          : NaN;
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      errors.quantityInStock = `${LABELS.quantityInStock} must be a whole number of 0 or more.`;
    } else {
      value.quantityInStock = quantity;
    }
  }

  // Barcodes: optional, digits only, fixed length
  const barcode = (field, digits) => {
    const raw = body[field];
    if (isBlank(raw)) {
      value[field] = '';
      return;
    }
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (typeof raw === 'string' && !trimmed) {
      value[field] = '';
      return;
    }
    if (!new RegExp(`^\\d{${digits}}$`).test(trimmed)) {
      errors[field] = `${LABELS[field]} must be exactly ${digits} digits.`;
      return;
    }
    value[field] = trimmed;
  };

  barcode('barcodeEAN_13', 13);
  barcode('barcodeUPC_A', 12);

  // Image URL: optional, http(s) only
  text('imageUrl', false);
  if (value.imageUrl) {
    let url = null;
    try {
      url = new URL(value.imageUrl);
    } catch {
      url = null;
    }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
      errors.imageUrl = `${LABELS.imageUrl} must be a valid http or https URL.`;
      delete value.imageUrl;
    }
  }

  return { errors, value };
};

export async function POST(req) {
  if (req.method !== "POST") {
    return NextResponse.json({ message: "Unsupported method or format" }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const { errors, value: data } = validateMedicine(body);
  if (Object.keys(errors).length > 0) {
    return NextResponse.json(
      { error: Object.values(errors).join(' '), errors },
      { status: 400 }
    );
  }

  try {
    // Connect to the database
    await initiMongoose();

    // Check for existing unique attributes (blank barcodes are not compared)
    const conflictChecks = [{ shelfNumber: data.shelfNumber }];
    if (data.barcodeEAN_13) conflictChecks.push({ barcodeEAN_13: data.barcodeEAN_13 });
    if (data.barcodeUPC_A) conflictChecks.push({ barcodeUPC_A: data.barcodeUPC_A });

    const existingMedicine = await Medicine.findOne({ $or: conflictChecks });

    if (existingMedicine) {
      let errorMessage = 'There is a conflict with an existing record: ';
      if (existingMedicine.shelfNumber === data.shelfNumber) {
        errorMessage += 'Shelf number is already filled. ';
      }
      if (data.barcodeEAN_13 && existingMedicine.barcodeEAN_13 === data.barcodeEAN_13) {
        errorMessage += 'EAN-13 barcode is already filled. ';
      }
      if (data.barcodeUPC_A && existingMedicine.barcodeUPC_A === data.barcodeUPC_A) {
        errorMessage += 'UPC-A barcode is already filled. ';
      }
      return NextResponse.json({ error: errorMessage.trim() }, { status: 409 });
    }

    const newMedicine = new Medicine(data);

    await newMedicine.save();

    return NextResponse.json(newMedicine, { status: 201 });
  } catch (error) {
    console.error("Error in adding data:", error);
    // Unique index violation that slipped past the check above
    if (error?.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];
      return NextResponse.json(
        { error: `${LABELS[field] || 'A unique field'} is already used by another medicine.` },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "There was an error" }, { status: 500 });
  }
}
