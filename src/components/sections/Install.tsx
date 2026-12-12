import { motion } from "framer-motion";
import { StarButton } from "../StarButton";
import { SectionHeader } from "../ui/SectionHeader";
import { Button } from "../ui/Button";
import { CopyButton } from "../ui/CopyButton";

export function Install() {
  return (
    <section
      id="instalacion"
      className="py-24 bg-surface"
    >
      <div className="max-w-4xl mx-auto px-6">
        <SectionHeader
          title="Empieza en 30 segundos"
          description="Instala Forge en tu proyecto o de forma global"
        />
        <div className="grid md:grid-cols-2 gap-6 mb-12">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="p-8 bg-dark border border-accent/20"
          >
            <div className="text-sm font-medium mb-2 text-accent">
              En un proyecto
            </div>
            <h3 className="text-lg font-semibold mb-4 text-ink font-display tracking-wider">
              Instalación local
            </h3>
            <div className="flex items-center justify-between gap-3 bg-surface p-4">
              <code className="text-sm leading-relaxed text-light font-display tracking-wider break-all">
                npx @ronaldjdevfs/forge install
              </code>
              <CopyButton text="npx @ronaldjdevfs/forge install" />
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 }}
            className="p-8 bg-dark border border-accent/20"
          >
            <div className="text-sm font-medium mb-2 text-accent">
              Global
            </div>
            <h3 className="text-lg font-semibold mb-4 text-ink font-display tracking-wider">
              Disponible en todos tus proyectos
            </h3>
            <div className="flex items-center justify-between gap-3 bg-surface p-4">
              <code className="text-sm leading-relaxed text-light font-display tracking-wider break-all">
                npx @ronaldjdevfs/forge install --global
              </code>
              <CopyButton text="npx @ronaldjdevfs/forge install --global" />
            </div>
          </motion.div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.3 }}
          className="p-8 bg-dark border border-accent/20"
        >
          <h3 className="text-lg font-semibold mb-4 text-ink font-display tracking-wider">
            Instalación multi-agente
          </h3>
          <p className="text-sm text-light/70 mb-4">
            Forge se despliega como skill en múltiples agentes de IA simultáneamente:
          </p>
          <div className="grid md:grid-cols-2 gap-3 mb-4">
            {[
              { flag: '--opencode', agent: 'OpenCode', hook: 'forgeSentinel' },
              { flag: '--cursor', agent: 'Cursor', hook: 'forgeSmith' },
              { flag: '--claude', agent: 'Claude Code', hook: 'forgeSentinel' },
              { flag: '--codex', agent: 'Codex CLI', hook: 'forgeSentinel' },
              { flag: '--gemini', agent: 'Gemini', hook: 'SKILL.md' },
              { flag: '--all', agent: 'Todos', hook: '—' },
            ].map((a) => (
              <div key={a.flag} className="flex items-center gap-3 p-3 bg-surface border border-accent/15">
                <code className="text-xs text-accent font-mono">{a.flag}</code>
                <span className="text-sm text-light flex-1">{a.agent}</span>
                <span className="text-xs text-light/50 font-mono">{a.hook}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 bg-surface p-4">
            <code className="text-sm leading-relaxed text-light font-display tracking-wider break-all">
              npx @ronaldjdevfs/forge install --all
            </code>
            <CopyButton text="npx @ronaldjdevfs/forge install --all" />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.3 }}
          className="text-center"
        >
          <p className="text-sm mb-4 text-light/50">
            Requiere Node.js ≥ 18
          </p>
          <div className="flex flex-wrap justify-center gap-4">
            <Button variant="primary" href="https://github.com/ronaldjdev/forge" target="_blank" rel="noopener noreferrer" className="px-8 py-4 text-lg">
              Ver en GitHub
            </Button>
            <StarButton />
          </div>
        </motion.div>
      </div>
    </section>
  );
}
