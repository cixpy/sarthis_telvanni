require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Limite aumentado para 15mb para suportar troca de fotos (Base64) nas invocações e retrato
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Serve os arquivos estáticos (seu HTML e pasta images/)
app.use(express.static(path.join(__dirname, 'public')));

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};

const DB_NAME = process.env.DB_NAME || 'mundo_das_fendas';
let pool;

/**
 * Cria o banco de dados e as tabelas automaticamente na inicialização
 */
async function initDatabase() {
  try {
    // 1. Conexão inicial sem banco definido para criar o Schema se não existir
    const connection = await mysql.createConnection(dbConfig);
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    await connection.end();

    // 2. Cria o Pool conectado diretamente ao banco criado
    pool = mysql.createPool({
      ...dbConfig,
      database: DB_NAME,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });

    // 3. Cria a tabela principal das fichas
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS fichas_personagens (
        id VARCHAR(100) PRIMARY KEY,
        nome_personagem VARCHAR(150) NOT NULL DEFAULT 'Sarthis Telvanni',
        nivel INT NOT NULL DEFAULT 4,
        dados_ficha JSON NOT NULL,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `;

    await pool.query(createTableQuery);
    console.log(`[MySQL] Banco "${DB_NAME}" e tabela "fichas_personagens" verificados/criados com sucesso.`);
  } catch (error) {
    console.error('[MySQL] Erro fatal ao inicializar o banco de dados:', error.message);
    process.exit(1);
  }
}

// ============================================================================
// ROTAS DA API PARA A FICHA
// ============================================================================

/**
 * GET /api/ficha/:id
 * Carrega os dados salvos da ficha (ex: /api/ficha/sarthis-telvanni)
 */
app.get('/api/ficha/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await pool.query(
      'SELECT id, nome_personagem, nivel, dados_ficha, atualizado_em FROM fichas_personagens WHERE id = ?',
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ encontrado: false, mensagem: 'Nenhuma ficha salva no banco ainda.' });
    }

    const ficha = rows[0];
    // Garante que dados_ficha seja retornado como objeto JSON
    const dados = typeof ficha.dados_ficha === 'string'
      ? JSON.parse(ficha.dados_ficha)
      : ficha.dados_ficha;

    res.json({
      encontrado: true,
      id: ficha.id,
      atualizado_em: ficha.atualizado_em,
      dados,
    });
  } catch (error) {
    console.error('Erro ao buscar ficha:', error);
    res.status(500).json({ erro: 'Erro interno ao buscar dados no MySQL.' });
  }
});

/**
 * POST /api/ficha/:id
 * Salva ou atualiza (UPSERT) qualquer alteração feita no HTML
 */
app.post('/api/ficha/:id', async (req, res) => {
  const { id } = req.params;
  const payload = req.body;

  if (!payload || Object.keys(payload).length === 0) {
    return res.status(400).json({ erro: 'Nenhum dado enviado para salvar.' });
  }

  const nomePersonagem = payload.nome || 'Sarthis Telvanni';
  const nivel = Number(payload.nivel) || 4;
  const jsonString = JSON.stringify(payload);

  try {
    const upsertQuery = `
      INSERT INTO fichas_personagens (id, nome_personagem, nivel, dados_ficha)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        nome_personagem = VALUES(nome_personagem),
        nivel = VALUES(nivel),
        dados_ficha = VALUES(dados_ficha);
    `;

    await pool.query(upsertQuery, [id, nomePersonagem, nivel, jsonString]);

    res.json({
      sucesso: true,
      mensagem: 'Ficha sincronizada com o MySQL.',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Erro ao salvar ficha:', error);
    res.status(500).json({ erro: 'Falha ao gravar alterações no MySQL.' });
  }
});

/**
 * DELETE /api/ficha/:id
 * Usado quando você clicar em "Resetar Padrão" na ficha
 */
app.delete('/api/ficha/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM fichas_personagens WHERE id = ?', [id]);
    res.json({ sucesso: true, mensagem: 'Dados do banco removidos. Padrão restaurado.' });
  } catch (error) {
    console.error('Erro ao resetar ficha:', error);
    res.status(500).json({ erro: 'Erro ao limpar dados no MySQL.' });
  }
});

// Inicializa o banco primeiro e depois sobe o servidor HTTP
initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`Servidor rodando em: http://localhost:${PORT}`);
  });
});
