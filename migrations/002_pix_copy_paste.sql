-- Código "copia e cola" do Pix (campo qr_code da Pagsmile), para o cliente pagar sem abrir a payUrl.
ALTER TABLE payments ADD COLUMN pix_copy_paste TEXT;

-- A Pagsmile exige customer.name; passa a ser obrigatório também aqui.
UPDATE payments SET customer_name = 'Cliente' WHERE customer_name IS NULL;
ALTER TABLE payments ALTER COLUMN customer_name SET NOT NULL;
