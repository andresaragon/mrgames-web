import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
// @ts-expect-error módulo JS sin tipos (se inserta tal cual en n8n)
import { armarCopy, bonoDe, formatoDe } from "../n8n/copy/armar-copy.js"
// @ts-expect-error script JS sin tipos
import { REDES, codigoNodo, consulta, generar, parchearExport } from "../scripts/n8n-copy.mjs"

const juego = { id: 1, name: "Forza Horizon 5", slug: "forza-horizon-5", price: 89000, platform: "Xbox", image_url: "https://x/a.jpg" }
const extras = [
  { name: "Halo Infinite", slug: "halo-infinite", price: 55000, platform: "Xbox" },
  { name: "Starfield", slug: "starfield", price: 120000, platform: "Xbox" },
]
const fijo = () => 0

describe("bonoDe sigue las reglas publicadas en /bonos", () => {
  it.each([
    [59000, "bono", 15000],
    [59999, "bono", 15000],
    [60000, "elige", 15000],
    [99000, "elige", 15000],
    [99500, "elige", 25000],
    [100000, "regalo_y_bono", 25000],
    [250000, "regalo_y_bono", 25000],
  ])("%i COP → %s de %i", (precio, tipo, valor) => {
    const b = bonoDe(precio)
    expect(b.tipo).toBe(tipo)
    expect(b.valor).toBe(valor)
    expect(b.texto).toContain(("$" + valor.toLocaleString("es-CO")))
  })
})

describe("formatoDe", () => {
  it("cada día tiene su formato", () => {
    expect(formatoDe(5, extras, 120000)).toBe("viernes")
    expect([1, 2, 3, 4, 6, 7].map((d) => formatoDe(d, extras, 89000))).toEqual(
      ["combo", "dia", "versus", "dia", "sabado", "domingo"])
  })
  it("sin juegos extra, lunes y miércoles caen a juego del día", () => {
    expect(formatoDe(1, [extras[0]], 89000)).toBe("dia")
    expect(formatoDe(3, [], 89000)).toBe("dia")
    expect(formatoDe(3, undefined, 89000)).toBe("dia")
  })
  it("viernes y sábado no prometen un premio que ese precio no da", () => {
    expect(formatoDe(5, extras, 89000)).toBe("dia")
    expect(formatoDe(6, extras, 29000)).toBe("dia")
    expect(formatoDe(6, extras, 120000)).toBe("dia")
  })
})

describe("armarCopy", () => {
  it("el juego del día dice el bono exacto de ese precio", () => {
    const { caption, formato } = armarCopy(juego, { red: "facebook", dia: 2, rnd: fijo })
    expect(formato).toBe("dia")
    expect(caption).toContain("Forza Horizon 5 · Xbox")
    expect(caption).toContain("$89.000 COP")
    expect(caption).toContain(bonoDe(89000).texto)
  })

  it("el combo nombra los tres juegos con su precio", () => {
    const { caption, formato } = armarCopy(juego, { red: "facebook", dia: 1, extras, rnd: fijo })
    expect(formato).toBe("combo")
    for (const g of [juego, ...extras]) expect(caption).toContain(`${g.name} · Xbox — $${g.price.toLocaleString("es-CO")} COP`)
    expect(decodeURIComponent(caption)).toContain("me interesa el combo de la semana: Forza Horizon 5, Halo Infinite, Starfield.")
  })

  it("el duelo pide comentar, sin premio a cambio de interactuar", () => {
    const { caption } = armarCopy(juego, { red: "instagram", dia: 3, extras, rnd: fijo })
    expect(caption).toContain("Comenta 1 o 2")
    expect(caption).not.toMatch(/comenta[^\n]*(gana|bono|regalo)/i)
    expect(caption).not.toMatch(/(comparte|etiqueta|síguenos)[^\n]*(gana|bono|regalo)/i)
  })

  it("Facebook lleva enlaces y Instagram texto plano con el número visible", () => {
    const f = armarCopy(juego, { red: "facebook", dia: 5, rnd: fijo }).caption
    const i = armarCopy(juego, { red: "instagram", dia: 5, rnd: fijo }).caption
    expect(f).toContain("https://wa.me/573235045163?text=")
    expect(f).toContain("https://mrgames.com.co/bonos")
    expect(i).not.toContain("http")
    expect(i).toContain("+57 323 504 5163")
    expect(i).toContain("mrgames.com.co/bonos")
  })

  it("todo formato remite a las condiciones y lleva 6 hashtags o menos", () => {
    for (const red of ["facebook", "instagram"]) {
      for (let dia = 1; dia <= 7; dia++) {
        const { caption } = armarCopy(juego, { red, dia, extras, rnd: Math.random })
        expect(caption).toContain("mrgames.com.co/bonos")
        const tags = caption.split("\n").at(-1)!.split(" ")
        expect(tags[0]).toBe("#MrGames")
        expect(tags.length).toBeLessThanOrEqual(6)
      }
    }
  })

  it("el domingo resume las mismas reglas de /bonos", () => {
    const { caption } = armarCopy(juego, { red: "facebook", dia: 7, rnd: fijo })
    const pagina = readFileSync(path.resolve(__dirname, "../app/bonos/page.tsx"), "utf8")
    for (const cifra of ["$59.000", "$60.000", "$99.000", "$100.000", "$15.000", "$25.000"]) {
      expect(caption).toContain(cifra)
      expect(pagina).toContain(cifra.replace("$", "$"))
    }
  })

  it("acepta los precios como texto, como los devuelve Postgres en n8n", () => {
    const { caption } = armarCopy({ ...juego, price: "109900.00" }, { red: "facebook", dia: 1, extras: [{ ...extras[0], price: "55000.00" }, extras[1]], rnd: fijo })
    expect(caption).toContain("$109.900 COP")
    expect(caption).toContain("$55.000 COP")
    expect(bonoDe("109900.00").tipo).toBe("regalo_y_bono")
  })

  it("rechaza datos incompletos y redes desconocidas", () => {
    expect(() => armarCopy({ ...juego, slug: "" }, { red: "facebook", dia: 2 })).toThrow(/incompletos/)
    expect(() => armarCopy({ ...juego, price: 0 }, { red: "facebook", dia: 2 })).toThrow(/incompletos/)
    expect(() => armarCopy(juego, { red: "tiktok", dia: 2 })).toThrow(/red desconocida/)
  })

  it("ignora extras sin precio o sin slug", () => {
    const malos = [{ name: "X", slug: "", price: 10 }, { name: "Y", slug: "y", price: 0 }]
    expect(armarCopy(juego, { red: "facebook", dia: 1, extras: malos, rnd: fijo }).formato).toBe("dia")
  })
})

describe("workflows generados", () => {
  it("los JSON del repo están al día con el módulo y la consulta", () => {
    for (const red of Object.keys(REDES)) {
      const actual = readFileSync(path.resolve(__dirname, "..", REDES[red].archivo), "utf8")
      expect(generar(red)).toBe(actual)
    }
  })

  it("el código del nodo corre como en n8n para cada red y día", () => {
    for (const red of Object.keys(REDES)) {
      const nodo = new Function("$input", codigoNodo(red))
      for (let dia = 1; dia <= 7; dia++) {
        const [{ json }] = nodo({ first: () => ({ json: { ...juego, dia: String(dia), extras } }) })
        expect(json.caption).toContain("Forza Horizon 5")
        expect(json.id).toBe(1)
      }
    }
  })

  it("Instagram sigue rechazando portadas que no son JPEG", () => {
    const nodo = new Function("$input", codigoNodo("instagram"))
    expect(() => nodo({ first: () => ({ json: { ...juego, image_url: "https://x/a.webp", dia: 2 } }) })).toThrow(/JPEG/)
  })

  it("la consulta usa la tabla de cada red y no deja marcadores", () => {
    expect(consulta("facebook")).toContain("public.fb_posts")
    expect(consulta("instagram")).toContain("public.ig_posts")
    for (const red of Object.keys(REDES)) expect(consulta(red)).not.toContain("{{")
  })

  it("el repo público no guarda correos reales", () => {
    for (const red of Object.keys(REDES)) {
      expect(readFileSync(path.resolve(__dirname, "..", REDES[red].archivo), "utf8")).not.toMatch(/@gmail\.com/i)
    }
  })

  it("el parche del export vivo cambia solo los dos nodos y conserva lo demás", () => {
    for (const red of Object.keys(REDES)) {
      const vivo = JSON.parse(readFileSync(path.resolve(__dirname, "..", REDES[red].archivo), "utf8"))
      vivo.id = "ID-VIVO"
      for (const n of vivo.nodes) if (n.name === "Armar copy") n.parameters.jsCode = "viejo"
      const [nuevo] = parchearExport(red, [vivo])
      expect(nuevo.id).toBe("ID-VIVO")
      expect(nuevo.nodes.find((n: { name: string }) => n.name === "Armar copy").parameters.jsCode).toBe(codigoNodo(red))
      expect(nuevo.nodes.length).toBe(vivo.nodes.length)
      expect(JSON.stringify(nuevo.connections)).toBe(JSON.stringify(vivo.connections))
    }
  })

  it("el parche rechaza un export de otro workflow", () => {
    const otro = JSON.parse(readFileSync(path.resolve(__dirname, "..", REDES.facebook.archivo), "utf8"))
    expect(() => parchearExport("instagram", otro)).toThrow(/se esperaba/)
    expect(() => parchearExport("facebook", [otro, otro])).toThrow(/2 workflows/)
  })
})
