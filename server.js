require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json());

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function authenticateMerchant(req, res, next) {
  const apiKey = req.header('x-api-key');
  if (!apiKey) return res.status(401).json({ error: 'مفتاح API مفقود' });

  const { data, error } = await supabase
    .from('merchants')
    .select('id, name, platform')
    .eq('api_key', apiKey)
    .single();

  if (error || !data) return res.status(401).json({ error: 'مفتاح API غير صالح' });

  req.merchant = data;
  next();
}

app.get('/api/v1/health', (req, res) => {
  res.json({ status: 'ok', service: 'smart-address-system' });
});

app.post('/api/v1/orders', authenticateMerchant, async (req, res) => {
  const { lat, lng, emirate, building, floor, apartment, deliveryWindow, externalOrderId } = req.body;

  if (lat == null || lng == null) return res.status(400).json({ error: 'الإحداثيات مطلوبة' });
  if (!building) return res.status(400).json({ error: 'رقم البناية/الفيلا مطلوب' });

  const { data: codeData, error: codeErr } = await supabase.rpc('generate_smart_code', { p_emirate: emirate });
  if (codeErr) return res.status(500).json({ error: 'تعذّر توليد الرمز', details: codeErr.message });
  const code = codeData;

  const { data, error } = await supabase
    .from('orders')
    .insert({
      merchant_id: req.merchant.id,
      code,
      location: `SRID=4326;POINT(${lng} ${lat})`,
      emirate,
      building,
      floor,
      apartment,
      delivery_window: deliveryWindow,
      external_order_id: externalOrderId || null
    })
    .select('id, code, created_at')
    .single();

  if (error) return res.status(500).json({ error: 'تعذّر حفظ الطلب', details: error.message });

  res.status(201).json({
    code: data.code,
    orderId: data.id,
    mapLink: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`,
    createdAt: data.created_at
  });
});

app.get('/api/v1/orders', authenticateMerchant, async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);

  const { data, error } = await supabase
    .  .from('orders_view')

    .select('id, code, emirate, building, floor, apartment, delivery_window, external_order_id, created_at, location')
    .eq('merchant_id', req.merchant.id)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) return res.status(500).json({ error: 'تعذّر جلب الطلبات', details: error.message });

  res.json({ orders: data });
});

app.post('/api/v1/merchants', async (req, res) => {
  const { name, platform } = req.body;
  if (!name) return res.status(400).json({ error: 'اسم المتجر مطلوب' });

  const { data, error } = await supabase
    .from('merchants')
    .insert({ name, platform: platform || 'custom' })
    .select('id, name, platform, api_key')
    .single();

  if (error) return res.status(500).json({ error: 'تعذّر إنشاء التاجر', details: error.message });

  res.status(201).json(data);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ Smart Address API listening on port ${PORT}`));
