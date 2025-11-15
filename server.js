// server.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const admin = require('firebase-admin');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Initialize Firebase Admin using service account JSON path from env
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './serviceAccountKey.json';
const serviceAccount = require(serviceAccountPath);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

// Optional: SendGrid setup (if using SendGrid)
let sendEmailNotification;
if (process.env.SENDGRID_API_KEY) {
  const sgMail = require('@sendgrid/mail');
  sgMail.setApiKey(process.env.SENDGRID_API_KEY);
  sendEmailNotification = async (contact) => {
    const msg = {
      to: process.env.NOTIFY_TO_EMAIL, // your inbox
      from: process.env.NOTIFY_FROM_EMAIL, // verified sender
      subject: `New contact from ${contact.name}`,
      text: `Name: ${contact.name}\nEmail: ${contact.email}\nMessage:\n${contact.message}`,
      html: `<p><strong>Name:</strong> ${contact.name}</p>
             <p><strong>Email:</strong> ${contact.email}</p>
             <p><strong>Message:</strong><br/>${contact.message}</p>`
    };
    return sgMail.send(msg);
  };
} else if (process.env.SMTP_HOST) {
  // fallback: nodemailer if SMTP env vars provided
  const nodemailer = require('nodemailer');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true', // true for 465
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
  sendEmailNotification = async (contact) => {
    const info = await transporter.sendMail({
      from: process.env.NOTIFY_FROM_EMAIL,
      to: process.env.NOTIFY_TO_EMAIL,
      subject: `New contact from ${contact.name}`,
      text: `Name: ${contact.name}\nEmail: ${contact.email}\nMessage:\n${contact.message}`,
      html: `<p><strong>Name:</strong> ${contact.name}</p>
             <p><strong>Email:</strong> ${contact.email}</p>
             <p><strong>Message:</strong><br/>${contact.message}</p>`
    });
    return info;
  };
} else {
  // No email provider configured: make sendEmailNotification a no-op
  sendEmailNotification = async () => null;
}

// POST /contact - receive contact form
app.post('/contact', async (req, res) => {
  try {
    const { name, email, message } = req.body;

    // Basic validation
    if (!name || !email || !message) {
      return res.status(400).json({ error: 'name, email and message are required' });
    }
    // Optional: more validation here (email format etc.)

    const contact = {
      name,
      email,
      message,
      receivedAt: admin.firestore.FieldValue.serverTimestamp(),
      // optionally save user-agent, ip, etc.
    };

    // Save to Firestore "contacts" collection
    const docRef = await db.collection('contacts').add(contact);

    // Attempt to send notification email (if configured)
    try {
      await sendEmailNotification({ name, email, message });
    } catch (emailErr) {
      console.warn('Email send failed:', emailErr.message || emailErr);
      // don't fail the whole request if email fails
    }

    return res.status(201).json({ id: docRef.id, message: 'Contact saved' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// GET /contacts - list contacts (for teaching / testing)
app.get('/contacts', async (req, res) => {
  try {
    const snapshot = await db.collection('contacts').orderBy('receivedAt', 'desc').limit(100).get();
    const contacts = [];
    snapshot.forEach(doc => contacts.push({ id: doc.id, ...doc.data() }));
    res.json(contacts);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
