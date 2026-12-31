// Sample document for the printer test in Settings.
export const sampleDoc = (agent = 'Martin') => ({
  doc_type: 'CON', doc_no: 'CON-0000-0000', temp_no: '', datetime: new Date().toISOString(), agent,
  debtor_name: 'SAMPLE SHOP ENTERPRISE (TEST)', shop_name: 'SAMPLE GROCERY PASIR MAS',
  remarks: 'Test receipt - please ignore.',
  lines: [
    { item_code: 'ORI', item_name: 'Original', qty: 5, unit_price: 4.8, expiry_date: '2027-06-18', line_type: 'SHELF' },
    { item_code: 'SSB', item_name: 'Kerepek Ubi Sambal 300g (long name wraps)', qty: 3, unit_price: 7, expiry_date: '2027-04-12', line_type: 'SHELF' },
    { item_code: 'RACK', item_name: 'Rack', qty: 1, unit_price: 100, expiry_date: '', line_type: 'POSM' },
    { item_code: 'STRIP', item_name: 'Hanging strip', qty: 2, unit_price: 10, expiry_date: '', line_type: 'POSM' },
  ],
});
