export type Lang = 'en' | 'no'

const list = (text: string) => text.split(',').map((w) => w.trim()).filter(Boolean)

export const WORDS: Record<Lang, string[]> = {
  en: list(`
    cat, dog, horse, cow, pig, sheep, goat, rabbit, mouse, hedgehog, squirrel, fox, wolf, bear, moose, deer, lion, tiger, elephant, giraffe,
    zebra, monkey, gorilla, kangaroo, koala, panda, penguin, owl, duck, swan, chicken, parrot, flamingo, peacock, bat, snake, lizard, crocodile, turtle, frog,
    snail, spider, butterfly, bee, ladybug, ant, caterpillar, worm, fish, shark, whale, dolphin, octopus, jellyfish, crab, lobster, seahorse, starfish, dinosaur, dragon,
    unicorn, mermaid, ghost, witch, wizard, vampire, zombie, robot, alien, pirate, ninja, knight, king, queen, clown, astronaut, cowboy, chef, firefighter, snowman,
    scarecrow, skeleton, angel, baby, twins, apple, banana, pear, orange, lemon, strawberry, pineapple, watermelon, grapes, cherry, coconut, carrot, potato, tomato, onion,
    corn, mushroom, broccoli, pumpkin, cucumber, pizza, hamburger, hot dog, taco, sushi, spaghetti, sandwich, bread, cheese, egg, pancake, waffle, donut, cake, cupcake,
    cookie, ice cream, popcorn, lollipop, chocolate, coffee, teapot, milk, juice box, soup, house, castle, igloo, tent, lighthouse, windmill, church, barn, skyscraper, bridge,
    tunnel, pyramid, volcano, island, mountain, waterfall, beach, desert, forest, river, cave, sun, moon, star, cloud, rain, rainbow, lightning, tornado, snowflake,
    fire, campfire, tree, palm tree, cactus, flower, rose, sunflower, leaf, acorn, car, bus, truck, tractor, train, airplane, helicopter, rocket, submarine, sailboat,
    canoe, bicycle, motorcycle, scooter, skateboard, ambulance, fire truck, hot air balloon, parachute, traffic light, wheel, anchor, map, compass, suitcase, backpack, umbrella, hat, crown, glasses,
    sunglasses, scarf, mitten, sock, boot, high heels, dress, necktie, bow tie, belt, button, zipper, ring, necklace, watch, clock, alarm clock, hourglass, candle, lamp,
    light bulb, flashlight, chair, couch, bed, table, bookshelf, bathtub, toilet, shower, toothbrush, soap, mirror, comb, scissors, hammer, saw, screwdriver, nail, ladder,
    bucket, shovel, rake, broom, vacuum cleaner, washing machine, fridge, toaster, frying pan, fork, spoon, knife, cup, bottle, wine glass, straw, plate, key, lock, door,
    window, chimney, fence, mailbox, letter, stamp, book, newspaper, pencil, paintbrush, crayon, computer, keyboard, phone, television, camera, headphones, microphone, guitar, piano, drum,
    violin, trumpet, saxophone, accordion, football, basketball, tennis, baseball, golf, bowling, boxing, archery, skiing, ice skating, surfing, fishing, swimming, trophy, medal, dice,
    chess, puzzle, kite, balloon, yo-yo, teddy bear, doll, swing, slide, seesaw, trampoline, sandcastle, roller coaster, ferris wheel, carousel, present, birthday, fireworks, treasure chest, magnet,
    telescope, microscope, spider web, bird nest, footprint, skull, heart, eye, nose, ear, mouth, tooth, tongue, beard, mustache, hand, foot, elbow, brain, sleeping
  `),
  no: list(`
    katt, hund, hest, ku, gris, sau, geit, kanin, mus, pinnsvin, ekorn, rev, ulv, bjørn, elg, reinsdyr, løve, tiger, elefant, sjiraff,
    sebra, ape, gorilla, kenguru, koala, panda, pingvin, isbjørn, ugle, and, svane, høne, hane, papegøye, flamingo, påfugl, måke, flaggermus, slange, øgle,
    krokodille, skilpadde, frosk, snegle, edderkopp, sommerfugl, bie, marihøne, maur, larve, meitemark, mygg, fisk, laks, hai, hval, delfin, blekksprut, manet, krabbe,
    hummer, sjøhest, sjøstjerne, dinosaur, drage, enhjørning, havfrue, troll, nisse, spøkelse, heks, trollmann, vampyr, zombie, robot, romvesen, sjørøver, ninja, ridder, konge,
    dronning, klovn, astronaut, cowboy, kokk, brannmann, snømann, fugleskremsel, skjelett, engel, baby, viking, eple, banan, pære, appelsin, sitron, jordbær, blåbær, ananas,
    vannmelon, druer, kirsebær, kokosnøtt, gulrot, potet, tomat, løk, mais, sopp, brokkoli, gresskar, agurk, pizza, hamburger, pølse, taco, sushi, spagetti, brødskive,
    brød, brunost, ostehøvel, egg, pannekake, vaffel, smultring, kake, bolle, kanelbolle, pepperkake, is, popkorn, kjærlighet på pinne, sjokolade, kaffe, tekanne, melk, suppe, matpakke,
    hus, slott, iglo, telt, hytte, fyrtårn, vindmølle, kirke, stavkirke, låve, skyskraper, bro, tunnel, pyramide, vulkan, øy, fjell, fjord, foss, strand,
    ørken, skog, elv, hule, sol, måne, stjerne, sky, regn, regnbue, lyn, tornado, snøfnugg, istapp, nordlys, bål, tre, palme, kaktus, blomst,
    rose, solsikke, blad, grankongle, juletre, bil, buss, lastebil, traktor, tog, trikk, fly, helikopter, rakett, ubåt, seilbåt, ferge, kano, sykkel, motorsykkel,
    sparkesykkel, rullebrett, spark, ambulanse, brannbil, luftballong, fallskjerm, trafikklys, hjul, anker, kart, kompass, koffert, ryggsekk, paraply, lue, krone, briller, solbriller, skjerf,
    vott, sokk, støvel, kjole, bukse, bunad, strikkegenser, slips, sløyfe, belte, knapp, glidelås, ring, halskjede, armbåndsur, klokke, vekkerklokke, timeglass, stearinlys, lampe,
    lyspære, lommelykt, stol, sofa, seng, bord, bokhylle, badekar, toalett, dusj, tannbørste, såpe, speil, kam, saks, hammer, sag, skrutrekker, spiker, stige,
    bøtte, spade, rive, kost, støvsuger, vaskemaskin, kjøleskap, brødrister, stekepanne, gaffel, skje, kniv, kopp, flaske, vinglass, sugerør, tallerken, nøkkel, hengelås, dør,
    vindu, skorstein, gjerde, postkasse, brev, frimerke, bok, avis, blyant, pensel, datamaskin, tastatur, telefon, fjernsyn, kamera, hodetelefoner, mikrofon, gitar, piano, tromme,
    fiolin, trompet, saksofon, trekkspill, fotball, basketball, håndball, tennis, golf, bowling, boksing, bueskyting, ski, hoppbakke, skøyter, slalåm, surfing, fisking, svømming, pokal,
    medalje, terning, sjakk, puslespill, drage i snor, ballong, bamse, dukke, huske, sklie, trampoline, sandslott, berg-og-dal-bane, pariserhjul, karusell, gave, bursdag, fyrverkeri, skattekiste, magnet,
    teleskop, mikroskop, spindelvev, fuglereir, fotspor, flagg, hodeskalle, hjerte, øye, nese, øre, munn, tann, tunge, skjegg, bart, hånd, fot, albue, hjerne
  `),
}
