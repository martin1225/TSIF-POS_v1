// Sample document for the printer test in Settings.
export const sampleDoc = (agent = 'Martin') => ({
  doc_type: 'CN', doc_no: 'CN-0000-0000', temp_no: '', datetime: new Date().toISOString(), agent,
  debtor_name: 'SAMPLE SHOP ENTERPRISE (TEST)', shop_name: 'SAMPLE GROCERY PASIR MAS',
  remarks: 'Test receipt - please ignore.',
  lines: [
    { item_code: 'ORI', item_name: 'Original', qty: 5, unit_price: 4.8, expiry_date: '2027-06-18', line_type: 'CONSIGN' },
    { item_code: 'SKR', item_name: 'Sambal Kering 300g', qty: 3, unit_price: 7, expiry_date: '2027-04-12', line_type: 'CONSIGN' },
    { item_code: 'OTHER', item_name: 'Kuih Bangkit Coklat 60g (long name wraps)', qty: 2, unit_price: 5.5, expiry_date: '', line_type: 'CONSIGN' },
    { item_code: 'CUR', item_name: 'Curry', qty: 2, unit_price: 0, expiry_date: '2026-11-01', line_type: 'RETURN_EXPIRED' },
  ],
});
