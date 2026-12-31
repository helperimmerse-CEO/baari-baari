import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import { User } from './models.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB_NAME || 'baari_salon';
const email = (process.env.SUPER_ADMIN_EMAIL || 'laxmi.helperimmerse@gmail.com').toLowerCase().trim();
const password = process.env.SUPER_ADMIN_PASSWORD || '12345678';
const name = process.env.SUPER_ADMIN_NAME || 'Laxmi Sharma';

async function run() {
  if (!uri) throw new Error('MONGODB_URI missing in server/.env');
  await mongoose.connect(uri, { dbName });
  const passwordHash = await bcrypt.hash(password, 10);
  const existing = await User.findOne({ email });
  if (existing) {
    existing.role = 'super_admin';
    existing.name = name;
    existing.passwordHash = passwordHash;
    await existing.save();
    console.log(`Updated Super Admin: ${email}`);
  } else {
    await User.create({
      role: 'super_admin',
      name,
      email,
      phone: '',
      passwordHash,
    });
    console.log(`Created Super Admin: ${email}`);
  }
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Failed:', err.message);
  process.exit(1);
});
