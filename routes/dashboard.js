const express = require('express');
const db = require('../db');
const router = express.Router();

router.get('/', (req, res) => {
  const counts = {
    products: db.prepare(`SELECT COUNT(*) c FROM products WHERE status='active'`).get().c,
    customers: db.prepare(`SELECT COUNT(*) c FROM customers`).get().c,
    documents: db.prepare(`SELECT COUNT(*) c FROM documents`).get().c,
    quotes: db.prepare(`SELECT COUNT(*) c FROM quotes`).get().c,
    quotes_sent: db.prepare(`SELECT COUNT(*) c FROM quotes WHERE status IN ('sent','approved','won')`).get().c,
    quotes_amount: db.prepare(`SELECT IFNULL(SUM(total),0) s FROM quotes`).get().s,
    emails_30d: db.prepare(`SELECT COUNT(*) c FROM email_logs WHERE sent_at >= date('now','-30 days','localtime')`).get().c,
    downloads_30d: db.prepare(`SELECT COUNT(*) c FROM download_logs WHERE downloaded_at >= date('now','-30 days','localtime')`).get().c,
  };

  // 최근 7일 메일 추이
  const emailTrend = db.prepare(`
    SELECT date(sent_at) as d, COUNT(*) c
    FROM email_logs
    WHERE sent_at >= date('now','-6 days','localtime')
    GROUP BY date(sent_at)
    ORDER BY d
  `).all();

  // 최근 활동
  const recentEmails = db.prepare(`
    SELECT el.id, el.subject, el.to_email, el.sent_at, el.status, c.company
    FROM email_logs el LEFT JOIN customers c ON c.id = el.customer_id
    ORDER BY el.sent_at DESC LIMIT 5
  `).all();

  const recentQuotes = db.prepare(`
    SELECT q.id, q.quote_no, q.total, q.status, q.created_at, c.company
    FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id
    ORDER BY q.id DESC LIMIT 5
  `).all();

  // 상태별 견적 분포
  const quoteByStatus = db.prepare(`
    SELECT status, COUNT(*) c, IFNULL(SUM(total),0) s
    FROM quotes GROUP BY status
  `).all();

  res.json({ data: { counts, emailTrend, recentEmails, recentQuotes, quoteByStatus } });
});

module.exports = router;
